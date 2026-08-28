/**
 * PortfolioGPT — cost-optimised AWS deployment.
 *
 * Shape (see docs/AWS-DEPLOYMENT.md for the runbook this encodes):
 *   web    → App Runner, proxying /api/* into the VPC over a VPC connector
 *   api    → ECS Fargate, private, reached by DNS through Cloud Map
 *   worker → ECS Fargate, no ingress at all
 *   data   → RDS Postgres 16 (pgvector), ElastiCache Redis, S3
 *
 * Cost choices, and what each gives up:
 *   - No load balancer. App Runner reaches the API through Cloud Map service
 *     discovery instead of an internal ALB (~$16/mo saved). The trade is that
 *     nothing load-balances across API tasks, so this shape assumes one.
 *   - No NAT gateway (~$32/mo saved). ECS tasks sit in public subnets with
 *     public IPs for egress to ECR, Bedrock and S3; their security group allows
 *     no inbound from the internet. RDS and Redis stay in private subnets with
 *     no internet route at all.
 *   - Smallest usable instance classes, single-AZ, single task each.
 *
 * Both trades are reversible: set api_desired_count > 1 and put an internal ALB
 * in front, or add a NAT gateway and move the tasks to private subnets.
 */

terraform {
  required_version = ">= 1.6"

  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
    # Declared explicitly rather than left to implicit resolution — the DB
    # password depends on it, and an unpinned major version could change how
    # that value is generated and force a replacement.
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }

  # Fill these in from `terraform output backend_config` in ./bootstrap, then
  # re-run `terraform init`.
  backend "s3" {
    key     = "portfolio-gpt/terraform.tfstate"
    encrypt = true
    # bucket         = "..."
    # dynamodb_table = "portfolio-gpt-tflock"
    # region         = "..."
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project   = "portfolio-gpt"
      ManagedBy = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name = "portfolio-gpt"
  # Bedrock is region-limited for Claude and is usually not where the rest of
  # the stack lives; foundation-model ARNs carry an empty account field.
  bedrock_model_arns = [
    "arn:aws:bedrock:${var.bedrock_region}::foundation-model/anthropic.claude-*",
    "arn:aws:bedrock:${var.bedrock_region}::foundation-model/amazon.titan-embed-text-*",
  ]
}
