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
| **Bedrock region vs app region** | `ap-south-1` **does** carry current Claude models (verified 2026-08-29), so an India-facing deployment can keep everything in one region. Cross-region model calls work fine if you'd rather split, but prompt content — portfolio data — then leaves the region. Moving RDS later is the painful part, so pick now. |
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

### Point the health check at `/api/health/ready`, not `/api/health`

There are two endpoints and they are not interchangeable:

| Path | Behaviour | Use for |
|---|---|---|
| `/api/health` | Always `200`, with `{db, redis, s3, llm, llmProvider}` in the body | Humans, dashboards, confirming which provider a deploy picked up |
| `/api/health/ready` | `200` when the task can serve, `503` when it cannot | **The ALB target group health check** |

Targeting `/api/health` would report a task with a dead database as healthy,
since the failure is described in the body rather than the status code.

Only Postgres gates readiness. Redis, S3 and the model provider are excluded
deliberately: a task with Redis down still answers chat questions — only uploads
fail — and failing readiness on a *shared* dependency deregisters every task at
once, escalating a partial outage into a total one. Readiness answers "can this
instance serve?", not "is the whole system well?"

Both probes are bounded at 2s, so a stalled dependency reads as down instead of
holding the request open past the ALB's own timeout.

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

`apps/web` is Next.js 16 and builds from the same Dockerfile as the API, but as
a separate image and a separate process: `docker build --target web .`
(the default target is still the API, so Phase 4 is unchanged).

**The browser never talks to the API directly.** `next.config.js` rewrites
`/api/:path*` to `API_URL`, so every request is same-origin to the Next server,
which proxies it onward. Three consequences:

- **`API_URL` is a *build-time* value, not a runtime one.** `next build` resolves
  `rewrites()` and freezes the destination into `.next/routes-manifest.json`, so
  setting `API_URL` on a running container does nothing — the server falls back
  to `localhost:3001`, the page loads fine, and every `/api` call returns 500.
  Pass it as `--build-arg API_URL=…` per environment (a per-deploy builder like
  Amplify or App Runner sets it as an ordinary env var and gets the same result,
  because it builds after the variable exists). `WEB_ORIGIN` / CORS is not in the
  path at all, because the proxied request is server-to-server and carries no
  `Origin` header.
- **The API does not need to be internet-facing.** Put it behind an *internal*
  ALB in a private subnet with only the web service able to reach it. That is a
  strictly better posture than exposing both.
- **It cannot be a static export.** `rewrites()` is a server feature, so
  S3 + CloudFront static hosting is out — web needs a running Node process
  (Amplify, App Runner, or the `web` image running `next start`).

Because the SSE stream is proxied through the Next rewrite, verify token
streaming end to end after deploying — a proxy that buffers breaks it in exactly
the way described in the ALB section above, and this hop is easy to forget.

---

## Phase 8 — Verify, in this order

Each step isolates a different failure.

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://<alb>/api/health/ready
```
Expect `200`. A `503` means the task is up but cannot reach Postgres — the ALB is
seeing the same thing and will not route to it.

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
| ALB reports tasks healthy but every request 500s | Health check pointed at `/api/health` (always 200) instead of `/api/health/ready` |
| All tasks deregister at once during a Redis blip | Health check pointed at something that gates on Redis — `/api/health/ready` gates on Postgres only, by design |
| `Could not read the encrypted password`, intermittently | Two tasks with different keypairs, or a browser tab holding a key from before a restart |
| Chat dies mid-answer, no server error | ALB idle timeout too low |
| Tokens all arrive at once at the end | CloudFront or another buffering proxy in front of the API |
| `AccessDeniedException` on invoke | Model access not requested in that region, or the policy ARN names a different one |
| `expected 1024 dimensions, not 1536` | `EMBEDDING_DIMENSIONS` changed without running `npm run migrate` |
| Retrieval returns nothing | Column resized but corpus not re-seeded |
| Uploads accepted, never parse | Worker service not running, or `RUN_WORKER_INLINE` left `true` on the API |
| Web page loads, every `/api` request 500s with `ECONNREFUSED 127.0.0.1:3001` | `API_URL` set at runtime instead of `--build-arg` — the rewrite was baked at build time |
| `exec format error` on task start | Image built for arm64, Fargate running x86 — rebuild with `--platform linux/amd64` |

---

## Cost

Set a **Billing → Budgets** alert before the first deploy. Bedrock is
pay-per-token with no ceiling, the app has a per-session rate limit but no global
spend cap, and every `npm run eval` run makes real model calls.

The always-on floor is RDS + ElastiCache + ALB + Fargate tasks; Bedrock is
usage-driven on top. For a low-traffic portfolio deployment, consider stopping
RDS outside demo windows.
