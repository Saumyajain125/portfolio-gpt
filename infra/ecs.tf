/**
 * API and worker: one image, two entrypoints. The API registers in Cloud Map so
 * App Runner can resolve it by name without a load balancer.
 */

resource "aws_ecr_repository" "api" {
  name                 = "${local.name}-api"
  image_tag_mutability = "IMMUTABLE" # a tag always means one build
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_repository" "web" {
  name                 = "${local.name}-web"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

# Untagged layers accumulate silently and are pure cost.
resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      selection    = { tagStatus = "untagged", countType = "sinceImagePushed", countUnit = "days", countNumber = 7 }
      action       = { type = "expire" }
    }]
  })
}

resource "aws_ecs_cluster" "main" {
  name = local.name
}

resource "aws_cloudwatch_log_group" "api" {
  name              = "/ecs/${local.name}-api"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/ecs/${local.name}-worker"
  retention_in_days = var.log_retention_days
}

# ---- Service discovery (the internal ALB this shape does without) ----------

resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "portfolio.local"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "api" {
  name = "api"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id
    dns_records {
      ttl  = 10
      type = "A"
    }
    routing_policy = "MULTIVALUE"
  }

  # ECS deregisters unhealthy tasks; with no ALB this is what keeps a dead task
  # out of DNS.
  health_check_custom_config { failure_threshold = 1 }
}

# ---- Shared container config ------------------------------------------------

locals {
  api_image = "${aws_ecr_repository.api.repository_url}:${var.image_tag}"

  common_env = [
    { name = "NODE_ENV", value = "production" },
    { name = "PORT", value = "3001" },
    { name = "LLM_PROVIDER", value = "bedrock" },
    { name = "LLM_MODEL", value = var.llm_model },
    { name = "BEDROCK_REGION", value = var.bedrock_region },
    { name = "EMBEDDING_PROVIDER", value = var.embedding_provider },
    { name = "EMBEDDING_MODEL", value = var.embedding_model },
    { name = "EMBEDDING_DIMENSIONS", value = tostring(var.embedding_dimensions) },
    { name = "S3_BUCKET", value = aws_s3_bucket.statements.id },
    { name = "S3_REGION", value = var.region },
    # S3_ENDPOINT is deliberately unset: it is the MinIO switch, and setting it
    # also disables SSE-S3 on uploads.
    { name = "REDIS_URL", value = "redis://${aws_elasticache_cluster.main.cache_nodes[0].address}:6379" },
  ]

  common_secrets = [
    { name = "DATABASE_URL", valueFrom = aws_secretsmanager_secret.database_url.arn },
    { name = "PASSWORD_PRIVATE_KEY", valueFrom = data.aws_secretsmanager_secret.password_private_key.arn },
    { name = "PASSWORD_PUBLIC_KEY", valueFrom = data.aws_secretsmanager_secret.password_public_key.arn },
  ]
}

# ---- API --------------------------------------------------------------------

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api_cpu
  memory                   = var.api_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name         = "api"
    image        = local.api_image
    essential    = true
    portMappings = [{ containerPort = 3001, protocol = "tcp" }]

    environment = concat(local.common_env, [
      # The worker runs as its own service; keep it out of the API process.
      { name = "RUN_WORKER_INLINE", value = "false" },
      # Deliberately a variable rather than a reference to the App Runner URL:
      # App Runner depends on this service, so reading its URL here would make
      # the graph circular. Nothing depends on the value anyway — web proxies
      # /api/* server-side, so the browser is always same-origin and CORS is
      # never in the path. Set it only if you later expose the API directly.
      { name = "WEB_ORIGIN", value = var.web_origin },
    ])
    secrets = local.common_secrets

    # Uses the strict readiness endpoint: 503 when Postgres is unreachable, so a
    # task that cannot serve is replaced rather than left in DNS. /api/health
    # would be wrong here — it answers 200 even with a dead database.
    healthCheck = {
      command     = ["CMD-SHELL", "node -e \"fetch('http://localhost:3001/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.api.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "api"
      }
    }
  }])
}

resource "aws_ecs_service" "api" {
  name            = "${local.name}-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api_desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets = aws_subnet.public[*].id
    # Egress to ECR, Bedrock and S3 without a NAT gateway. The security group
    # permits no inbound from the internet.
    assign_public_ip = true
    security_groups  = [aws_security_group.ecs.id]
  }

  service_registries {
    registry_arn = aws_service_discovery_service.api.arn
  }

  # Single task: let the old one go before the new one starts rather than
  # requiring headroom for two.
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
}

# ---- Worker -----------------------------------------------------------------

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.worker_cpu
  memory                   = var.worker_memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([{
    name      = "worker"
    image     = local.api_image
    essential = true
    command   = ["node", "apps/api/dist/worker.js"]

    environment = concat(local.common_env, [
      { name = "RUN_WORKER_INLINE", value = "false" },
    ])
    secrets = local.common_secrets

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.worker.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "worker"
      }
    }
  }])
}

resource "aws_ecs_service" "worker" {
  name            = "${local.name}-worker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.worker.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.public[*].id
    assign_public_ip = true
    security_groups  = [aws_security_group.ecs.id]
  }

  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
}
