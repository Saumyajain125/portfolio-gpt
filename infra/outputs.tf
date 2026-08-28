output "web_url" {
  description = "Public URL of the application. The only internet-facing endpoint."
  value       = "https://${aws_apprunner_service.web.service_url}"
}

output "ecr_api" {
  description = "Push the API image here before applying with a new image_tag."
  value       = aws_ecr_repository.api.repository_url
}

output "ecr_web" {
  value = aws_ecr_repository.web.repository_url
}

output "cluster" {
  description = "Needed to run the one-off migrate/seed task."
  value       = aws_ecs_cluster.main.name
}

output "migrate_task_command" {
  description = <<-EOT
    Stage 4: run migrations and seeds once, on the API image, inside the VPC.
    The first migration issues CREATE EXTENSION vector, so nothing else needs to
    touch the database out of band.
  EOT
  value = join(" ", [
    "aws ecs run-task",
    "--cluster ${aws_ecs_cluster.main.name}",
    "--task-definition ${aws_ecs_task_definition.api.family}",
    "--launch-type FARGATE",
    "--network-configuration 'awsvpcConfiguration={subnets=[${join(",", aws_subnet.public[*].id)}],securityGroups=[${aws_security_group.ecs.id}],assignPublicIp=ENABLED}'",
    "--overrides '{\"containerOverrides\":[{\"name\":\"api\",\"command\":[\"sh\",\"-c\",\"npm run migrate && npm run seed:all\"]}]}'",
  ])
}

output "db_endpoint" {
  value = aws_db_instance.main.endpoint
}

output "statements_bucket" {
  value = aws_s3_bucket.statements.id
}

output "estimated_monthly_usd" {
  description = <<-EOT
    Rough always-on floor, us-east-1, excluding Bedrock usage which is
    per-token and unbounded. Set a Billing budget before applying.
  EOT
  value = {
    rds_t4g_micro   = "~12 (+ ~2 storage)"
    elasticache_t4g = "~12"
    fargate_api     = "~9  (0.25 vCPU / 0.5 GB, always on)"
    fargate_worker  = "~9"
    app_runner_web  = "~5-25 (1 instance floor, scales with traffic)"
    nat_gateway     = "0   (deliberately not used)"
    load_balancer   = "0   (Cloud Map instead)"
    total_floor     = "~50-70 before any model calls"
    cheapest_lever  = "stop the RDS instance between demos; it restarts in minutes"
  }
}
