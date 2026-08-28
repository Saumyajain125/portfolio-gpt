# Deploying PortfolioGPT to AWS

An ordered runbook. Bedrock setup (model access, IAM, credentials) lives in
[AWS-BEDROCK.md](AWS-BEDROCK.md) and is referenced, not repeated.

This covers what is specific to *this* application. Generic ECS/RDS clicking is
left to the AWS console; what follows is the part a general guide will not tell
you, including four failure modes that are easy to hit and hard to diagnose.

---

## Phase 0 — Decide these before provisioning

| Decision | Why it has to come first |
|---|---|
| **Bedrock region vs app region** | Claude availability on Bedrock is region-limited; `ap-south-1` is the natural home for an India-facing app but likely lacks current models. Cross-region model calls are fine (normal HTTPS, some latency), but prompt content — portfolio data — crosses regions. Moving RDS later is the painful part, so pick now. |
| **Embedding width** | `EMBEDDING_DIMENSIONS` fixes the `doc_chunks.embedding vector(N)` column. Changing it later means a migration **and** a corpus re-seed. Keep OpenAI at 1536, or go Bedrock Titan v2 at 1024. See AWS-BEDROCK.md §6. |
| **One task or several** | With more than one API task you need a stable password keypair (below) and you should expect the cleanup cron to run on every instance. |

---

## Phase 1 — Bedrock

Follow [AWS-BEDROCK.md](AWS-BEDROCK.md) §2–§5: request model access in the
console (per region — the step people skip), attach the invoke policy, and
confirm locally with `LLM_PROVIDER=bedrock` before you deploy anything.

**Prove it works locally first.** Debugging model access through a container in
a private subnet is far worse than debugging it on your laptop.

---

## Phase 2 — Data stores

### RDS for PostgreSQL 16

pgvector is available on RDS PG 15.2+. After the instance is up, connect once and:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

The app's migrations assume the extension exists. Set `DATABASE_URL` to the
writer endpoint. Put it in a private subnet; the API and worker reach it through
their security group.

### ElastiCache for Redis

**Cluster mode must be OFF.** BullMQ needs a single logical keyspace and will
behave incorrectly against a sharded cluster. Set `REDIS_URL`.

### S3

Create the bucket, set `S3_BUCKET` and `S3_REGION`, and **leave `S3_ENDPOINT`
unset** — it is the MinIO switch, and setting it also disables SSE-S3 on uploads.

Raw statements must be deleted within 24h (FR-08). The in-app sweep is the real
enforcement; the bucket rule is the backstop:

```json
{ "Rules": [ { "ID": "expire-raw-statements-24h", "Status": "Enabled", "Filter": { "Prefix": "raw/" }, "Expiration": { "Days": 1 } } ] }
```

---

## Phase 3 — Secrets

Put these in **Secrets Manager** and reference them from the task definition's
`secrets` block, not `environment` — anything in `environment` is readable by
anyone with `ecs:DescribeTaskDefinition`.

- `DATABASE_URL`
- `PASSWORD_PUBLIC_KEY`, `PASSWORD_PRIVATE_KEY`
- `OPENAI_API_KEY` (only if you kept OpenAI embeddings)

**`PASSWORD_*` is not optional.** The API refuses to start without it under
`NODE_ENV=production`, which the Dockerfile sets. That is deliberate: the
fallback keypair is per-process, so with two tasks a browser that fetched the
public key from one gets `Could not read the encrypted password` from the other —
intermittently, in a way no single-instance test reproduces.

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out priv.pem && openssl pkey -in priv.pem -pubout -out pub.pem
```

Store both PEMs. **No AWS keys anywhere** — Bedrock and S3 both resolve through
the task role.

---

## Phase 4 — Image

One image, two entrypoints. Source is kept in the runtime layer so migrations and
seeds can run in-container.

```bash
aws ecr create-repository --repository-name portfolio-gpt --region "$AWS_REGION"
```

```bash
docker build --platform linux/amd64 -t portfolio-gpt:latest .
```

The `--platform` flag matters if you build on an M-series Mac and run Fargate on
x86; a native arm64 build will fail to start with an exec-format error. Tag and
push to ECR as usual.

---

## Phase 5 — ECS services

Two services from the same image.

| | API | Worker |
|---|---|---|
| Command | *(default)* `node apps/api/dist/main.js` | `node apps/api/dist/worker.js` |
| `RUN_WORKER_INLINE` | `false` | `false` |
| Load balancer | ALB → port 3001 | **none** |
| Scale | ≥ 2 for availability | 1 is fine to start |

Shared env: `NODE_ENV=production`, `PORT=3001`, `WEB_ORIGIN` (your web URL, for
CORS), `LLM_PROVIDER=bedrock`, `BEDROCK_REGION`, `LLM_MODEL`, `S3_*`,
`EMBEDDING_*`. Both need the task role from AWS-BEDROCK.md §3 plus the S3 policy.

### ALB settings that break SSE if you get them wrong

The chat endpoint is a long-lived `text/event-stream`. Two defaults will cut it:

- **Idle timeout — raise it from 60s to 300s+.** A multi-tool agent run can
  exceed a minute of wall time. The symptom is a chat that dies mid-answer with
  no server-side error.
- **Do not put CloudFront in front of the API.** It buffers responses, so tokens
  arrive in one lump at the end or not at all. The app already sets
  `X-Accel-Buffering: no`, which covers nginx-style proxies but not CloudFront.
  Front the *web* app with CloudFront if you like; leave the API on the ALB.

### The health check will lie to you

`GET /api/health` returns **200 with a status body** — `{db, redis, s3, llm,
llmProvider}` — even when Postgres is down. Point the ALB at it and a task with a
dead database still reports healthy.

Either accept that (the ALB then only detects a crashed process, which is most of
the value) or add a strict endpoint that returns 503 when `db` is down and target
that instead. Worth doing before you rely on auto-recovery.

---

## Phase 6 — Migrate and seed

Run once, as a one-off ECS task on the same image and network, with the same
secrets:

```bash
npm run migrate && npm run seed:all
```

`seed:all` covers schemes, corpus and eval fixtures. If you changed
`EMBEDDING_DIMENSIONS`, the `SyncEmbeddingDimension` migration resizes the column
and **drops existing chunks** — `seed:corpus` rebuilds them, so run the seed
before serving traffic or retrieval silently returns nothing.

---

## Phase 7 — Web

`apps/web` is Next.js 16 and is **not** in the Dockerfile. Deploy it with
Amplify, Vercel, or a second image running `next start`. Point its API calls at
the ALB, and set `WEB_ORIGIN` on the API to the web origin or CORS will reject
the browser.

---

## Phase 8 — Verify, in this order

Each step isolates a different failure.

```bash
curl -s https://<alb>/api/health
```
Expect `"llmProvider":"bedrock"` and `db/redis/s3` all `up`. An unset
`LLM_PROVIDER` silently means the direct Anthropic API — this is how you catch a
task that didn't pick up its config.

```bash
curl -N -X POST https://<alb>/api/chat -H 'Content-Type: application/json' -d '{"message":"What do I hold?"}'
```
`-N` disables curl buffering. You should see `event: token` frames arriving
progressively. If they all arrive at once, something in front of the API is
buffering.

Then upload a real CAS through the UI and confirm it reaches `PARSED` — that
exercises S3, the queue, the worker, and the password path end to end.

Finally, run the eval harness against the deployed config. Its CI gate compares
each run to the previous baseline *for the same provider*, so the first Bedrock
run establishes its own baseline rather than being judged against stub numbers.

---

## Failure modes worth memorising

| Symptom | Cause |
|---|---|
| Task exits immediately, logs `PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY are required` | Working as intended under `NODE_ENV=production` — inject the keypair (Phase 3) |
| `Could not read the encrypted password`, intermittently | Two tasks with different keypairs, or a browser tab holding a key from before a restart |
| Chat dies mid-answer, no server error | ALB idle timeout too low |
| Tokens all arrive at once at the end | CloudFront or another buffering proxy in front of the API |
| `AccessDeniedException` on invoke | Model access not requested in that region, or the policy ARN names a different one |
| `expected 1024 dimensions, not 1536` | `EMBEDDING_DIMENSIONS` changed without running `npm run migrate` |
| Retrieval returns nothing | Column resized but corpus not re-seeded |
| Uploads accepted, never parse | Worker service not running, or `RUN_WORKER_INLINE` left `true` on the API |
| `exec format error` on task start | Image built for arm64, Fargate running x86 — rebuild with `--platform linux/amd64` |

---

## Cost

Set a **Billing → Budgets** alert before the first deploy. Bedrock is
pay-per-token with no ceiling, the app has a per-session rate limit but no global
spend cap, and every `npm run eval` run makes real model calls.

The always-on floor is RDS + ElastiCache + ALB + Fargate tasks; Bedrock is
usage-driven on top. For a low-traffic portfolio deployment, consider stopping
RDS outside demo windows.
