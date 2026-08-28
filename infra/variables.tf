variable "region" {
  type        = string
  default     = "us-east-1"
  description = "Region for the application stack."
}

variable "bedrock_region" {
  type        = string
  default     = "us-east-1"
  description = <<-EOT
    Region where Bedrock model access was granted. May differ from `region`;
    Claude availability on Bedrock is region-limited. A cross-region value means
    prompt content — portfolio data — leaves `region` on every model call.
  EOT
}

variable "llm_model" {
  type        = string
  default     = "claude-sonnet-5"
  description = "Bare model id; the app adds the Bedrock `anthropic.` prefix."
}

variable "embedding_provider" {
  type        = string
  default     = "bedrock"
  description = "openai | bedrock | hashing."
}

variable "embedding_model" {
  type        = string
  default     = "amazon.titan-embed-text-v2:0"
  description = "Must agree with embedding_dimensions."
}

variable "embedding_dimensions" {
  type        = number
  default     = 1024
  description = <<-EOT
    Fixes the doc_chunks.embedding vector(N) column. Titan v2 emits 256/512/1024;
    OpenAI text-embedding-3-small emits 1536. Changing this later needs a
    migration *and* a corpus re-seed, so it is effectively a one-time decision.
  EOT

  validation {
    condition     = contains([256, 512, 1024, 1536], var.embedding_dimensions)
    error_message = "Must be 256, 512 or 1024 (Titan v2) or 1536 (Titan v1 / OpenAI)."
  }
}

variable "image_tag" {
  type        = string
  description = <<-EOT
    Tag of the API image already pushed to ECR. Passed per apply
    (`-var image_tag=$(git rev-parse --short HEAD)`) so a deploy is an explicit,
    reviewable change rather than an implicit :latest race.
  EOT
}

variable "web_image_tag" {
  type        = string
  description = "Tag of the web image already pushed to ECR."
}

# ---- Sizing: the cost-optimised defaults -----------------------------------

variable "db_instance_class" {
  type        = string
  default     = "db.t4g.micro"
  description = "Smallest Graviton class. Burstable; fine for demo traffic."
}

variable "db_allocated_storage" {
  type        = number
  default     = 20
  description = "GB. gp3 minimum billed is 20."
}

variable "db_multi_az" {
  type        = bool
  default     = false
  description = "Doubles the instance cost. Off for a portfolio deployment."
}

variable "redis_node_type" {
  type        = string
  default     = "cache.t4g.micro"
  description = "Single node, no replica."
}

variable "api_cpu" {
  type        = number
  default     = 256
  description = "Fargate CPU units (256 = 0.25 vCPU)."
}

variable "api_memory" {
  type        = number
  default     = 512
  description = "MiB. pdfjs parsing is the memory-hungry path; raise if the worker OOMs."
}

variable "api_desired_count" {
  type        = number
  default     = 1
  description = <<-EOT
    Kept at 1 deliberately: this shape has no load balancer, so a second task
    would receive no traffic through Cloud Map's single-record resolution.
    Raising it means adding an internal ALB too.
  EOT
}

variable "worker_cpu" {
  type    = number
  default = 256
}

variable "worker_memory" {
  type    = number
  default = 1024
}

variable "web_origin" {
  type        = string
  default     = "http://localhost:3000"
  description = <<-EOT
    CORS origin for the API. Unused in the default topology: web proxies
    /api/:path* server-side, so the browser never makes a cross-origin request.
    Only matters if the API is exposed directly to a browser.
  EOT
}

variable "log_retention_days" {
  type        = number
  default     = 14
  description = "CloudWatch retention. Indefinite retention is a silent cost."
}
