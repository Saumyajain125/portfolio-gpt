/** RDS Postgres (pgvector), ElastiCache Redis, and the raw-statement bucket. */

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

# Generated here but never written to a task definition in the clear — the
# connection string is assembled into a Secrets Manager entry (secrets.tf) and
# injected by ARN. The value does land in Terraform state, which is why the
# state bucket is encrypted and access-blocked.
resource "random_password" "db" {
  length  = 32
  special = false # avoids URL-encoding hazards in DATABASE_URL
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.db_instance_class

  allocated_storage     = var.db_allocated_storage
  max_allocated_storage = 100 # autoscale rather than over-provision up front
  storage_type          = "gp3"
  storage_encrypted     = true

  db_name  = "portfolio"
  username = "portfolio"
  password = random_password.db.result
  port     = 5432

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.data.id]
  publicly_accessible    = false
  multi_az               = var.db_multi_az

  backup_retention_period = 7
  skip_final_snapshot     = true # portfolio deployment; flip for anything real
  deletion_protection     = false
  apply_immediately       = true

  # pgvector ships with RDS PG 15.2+; `CREATE EXTENSION vector` is executed by
  # the app's own first migration, so no out-of-band SQL step is needed here.
  auto_minor_version_upgrade = true
}

resource "aws_elasticache_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

# Cluster mode is off by construction here: BullMQ needs a single logical
# keyspace and misbehaves against a sharded cluster.
resource "aws_elasticache_cluster" "main" {
  cluster_id           = local.name
  engine               = "redis"
  engine_version       = "7.1"
  node_type            = var.redis_node_type
  num_cache_nodes      = 1
  parameter_group_name = "default.redis7"
  port                 = 6379
  subnet_group_name    = aws_elasticache_subnet_group.main.name
  security_group_ids   = [aws_security_group.data.id]
}

# ---- Raw CAS storage --------------------------------------------------------

resource "aws_s3_bucket" "statements" {
  bucket = "${local.name}-statements-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_public_access_block" "statements" {
  bucket                  = aws_s3_bucket.statements.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "statements" {
  bucket = aws_s3_bucket.statements.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

# FR-08: raw statements are deleted 24h after upload. The in-app hourly sweep is
# the real enforcement — S3's minimum expiry granularity is a day, so this fires
# within 24-48h and exists as the backstop for anything the sweep misses.
resource "aws_s3_bucket_lifecycle_configuration" "statements" {
  bucket = aws_s3_bucket.statements.id
  rule {
    id     = "expire-raw-statements"
    status = "Enabled"
    filter { prefix = "raw/" }
    expiration { days = 1 }
  }
}
