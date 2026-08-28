/**
 * Stage 0 — run once, before anything else.
 *
 * Terraform cannot store its state in a bucket it creates in the same run, so
 * this tiny config uses local state to make the backend the main module needs.
 * Apply it once, commit nothing but the code, and never touch it again.
 *
 *   cd infra/bootstrap && terraform init && terraform apply
 */

terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}

provider "aws" {
  region = var.region
}

variable "region" {
  type        = string
  default     = "us-east-1"
  description = "Region for the state bucket. Keep it wherever you run the main module."
}

variable "state_bucket" {
  type        = string
  description = "Globally unique bucket name for Terraform state, e.g. portfolio-gpt-tfstate-<account-id>."
}

resource "aws_s3_bucket" "state" {
  bucket = var.state_bucket
}

# State is a credentials file in practice — a plan can contain secret values, and
# resource attributes are stored in the clear. Versioning also makes a corrupted
# or truncated state recoverable, which is the difference between a bad afternoon
# and rebuilding the environment by hand.
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Prevents two applies from racing. Costs pennies at this scale.
resource "aws_dynamodb_table" "lock" {
  name         = "portfolio-gpt-tflock"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "LockID"
  attribute {
    name = "LockID"
    type = "S"
  }
}

output "backend_config" {
  description = "Paste these into the backend block in ../main.tf."
  value = {
    bucket         = aws_s3_bucket.state.id
    dynamodb_table = aws_dynamodb_table.lock.name
    region         = var.region
  }
}
