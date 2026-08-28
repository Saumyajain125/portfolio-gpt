/**
 * Web on App Runner. This is the only internet-facing component: it terminates
 * TLS on an AWS-managed certificate and proxies /api/* into the VPC over the
 * connector, so the API needs no public ingress and no load balancer.
 */

resource "aws_apprunner_vpc_connector" "main" {
  vpc_connector_name = local.name
  subnets            = aws_subnet.public[*].id
  security_groups    = [aws_security_group.app_runner.id]
}

# App Runner's floor is one always-on instance; there is no scale-to-zero. The
# cost lever here is instance size and the ceiling, not the floor.
resource "aws_apprunner_auto_scaling_configuration_version" "web" {
  auto_scaling_configuration_name = local.name
  min_size                        = 1
  max_size                        = 2
  max_concurrency                 = 100
}

resource "aws_apprunner_service" "web" {
  service_name = "${local.name}-web"

  source_configuration {
    auto_deployments_enabled = false # deploys are explicit, via image tag

    authentication_configuration {
      access_role_arn = aws_iam_role.apprunner_ecr.arn
    }

    image_repository {
      image_identifier      = "${aws_ecr_repository.web.repository_url}:${var.web_image_tag}"
      image_repository_type = "ECR"

      image_configuration {
        port = "3000"
        runtime_environment_variables = {
          # next.config.js rewrites /api/:path* here. Resolved through Cloud Map
          # over the VPC connector — no load balancer, no public API endpoint.
          API_URL  = "http://api.portfolio.local:3001"
          NODE_ENV = "production"
        }
      }
    }
  }

  instance_configuration {
    cpu    = "256" # 0.25 vCPU
    memory = "512" # MiB
    # No instance role: the web container talks only to the API and needs no
    # AWS permissions of its own.
  }

  network_configuration {
    # All egress goes through the VPC so the API stays private. The web server
    # itself needs nothing from the internet.
    egress_configuration {
      egress_type       = "VPC"
      vpc_connector_arn = aws_apprunner_vpc_connector.main.arn
    }
  }

  health_check_configuration {
    protocol = "TCP" # the Next server accepts connections before RSC is warm
    interval = 10
    timeout  = 5
  }

  auto_scaling_configuration_arn = aws_apprunner_auto_scaling_configuration_version.web.arn

  # The API must exist in Cloud Map before web can usefully proxy to it.
  depends_on = [aws_ecs_service.api]
}
