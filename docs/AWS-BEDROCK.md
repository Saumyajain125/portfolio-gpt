# Running PortfolioGPT on AWS Bedrock

What you need to do on the AWS side to point this app at Claude on Amazon
Bedrock, plus the surrounding infrastructure the app expects.

The code side is already done — see [What changed in the code](#what-changed-in-the-code)
at the bottom. This document is the AWS work.

---

## 1. What "Bedrock" means here

Bedrock exposes Claude two different ways. This app uses the **Mantle endpoint**
(`https://bedrock-mantle.{region}.api.aws/anthropic`), which serves the same
Messages API as `api.anthropic.com`. That is why the switch is a transport swap:
the agent loop, tool schemas, streaming events and SSE contract are byte-identical
between the two providers, and the eval harness measures the same thing either way.

The older `bedrock-runtime` `InvokeModel` / `Converse` path — with ARN-style model
ids like `anthropic.claude-3-5-sonnet-20241022-v2:0` — is a different request shape
and is **not** what the agent uses. (The embedding provider does use
`bedrock-runtime`, because Titan is only offered there.)

Two consequences worth knowing before you start:

- **Model ids gain an `anthropic.` prefix** on Bedrock: `anthropic.claude-sonnet-5`.
  The app adds this for you, so `LLM_MODEL=claude-sonnet-5` works unchanged.
- **Not every Anthropic API feature exists on Bedrock.** The features this app
  relies on — streaming, tool use, prompt caching, token counting — are all
  supported. Message Batches, the Files API, and Anthropic's server-side tools
  (web search, code execution) are not; the app doesn't use them.

---

## 2. Enable Bedrock model access

This is the step people miss, and its failure mode looks like a bad model id.

1. Pick a region. Claude availability on Bedrock is region-limited, so check
   rather than assume — but don't assume the worst either: **`ap-south-1`
   (Mumbai) carries the current Claude models**, verified 2026-08-29, including
   `claude-sonnet-5`. An India-facing deployment does not have to send prompts
   across regions.

   It's still fine for Bedrock to live in a different region from your database
   and S3 bucket — the app makes a normal HTTPS call. Just be deliberate, since
   it means cross-region data flow for prompt content.

2. In the AWS console → **Bedrock** → **Model access** (in your chosen region),
   request access to the Anthropic Claude models you intend to use. Approval for
   Claude is typically immediate. Do this per region.

   **This is the step that actually blocks you, and neither the region list nor
   IAM will tell you it's missing.**

3. Confirm — and note that the obvious command is the wrong one:

```bash
aws bedrock list-foundation-models --region ap-south-1 --by-provider anthropic --query 'modelSummaries[].modelId' --output table
```

   That lists what exists **in the region**, not what your account may invoke. A
   model appears here and still 404s on every call. The command that answers the
   real question is:

```bash
aws bedrock get-foundation-model-availability --model-id anthropic.claude-sonnet-5 --region ap-south-1
```

   **Both of those describe *base* models, and Claude is normally invoked through
   an inference profile instead** — so a model you can actually use will often
   report `agreementAvailability: NOT_AVAILABLE` here. Do not conclude you are
   locked out on that basis. The list that matters is:

```bash
aws bedrock list-inference-profiles --region ap-south-1 --query 'inferenceProfileSummaries[?contains(inferenceProfileId,`anthropic`)].inferenceProfileId' --output text
```

   Set `LLM_MODEL` to one of those ids (`global.anthropic.claude-sonnet-4-6`,
   `apac.anthropic.claude-3-7-sonnet-…`). Current models sit under `global.`,
   older ones under a regional geography, and the split is not derivable from
   the name — so pass the full profile id rather than a bare model name.

   If invocation then fails with `INVALID_PAYMENT_INSTRUMENT`, the blocker is
   billing, not access: Anthropic models are billed via AWS Marketplace and
   require a valid payment method on the account. Amazon's own models keep
   working without one, which makes this look like a model-access problem when
   it is not.

4. If you'll use Bedrock for embeddings too, request access to
   **Amazon Titan Text Embeddings V2** in the same region.

---

## 3. IAM permissions

The app needs to invoke models, nothing else. Attach this to whatever principal
runs the API and worker — an ECS task role, an EKS service account, an EC2
instance profile, or a dev IAM user.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "InvokeClaudeViaMantle",
      "Effect": "Allow",
      "Action": ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      "Resource": [
        "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-*",
        "arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-*"
      ]
    }
  ]
}
```

Notes:

- Replace `us-east-1` with your Bedrock region. Foundation-model ARNs have an
  empty account field — the `::` is not a typo.
- Drop the `amazon.titan-embed-text-*` line if you're keeping OpenAI embeddings.
- **Do not create an IAM user with a static access key for the deployed app.**
  The SDK resolves credentials through the standard chain, so a task or instance
  role works with no secret in config at all. Static keys are for local dev only.

---

## 4. Credentials

The app never reads AWS credentials itself; both SDKs use the default chain, in
this order:

1. `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` (+ `AWS_SESSION_TOKEN`)
2. Shared config file profile (`AWS_PROFILE`, `~/.aws/credentials`) — includes SSO
3. ECS / EKS container credentials
4. EC2 instance metadata (IMDS)

**Local development.** Easiest path is SSO:

```bash
aws configure sso --profile portfolio-bedrock
aws sso login --profile portfolio-bedrock
export AWS_PROFILE=portfolio-bedrock
```

or a plain access key pair in `.env` if your org doesn't use SSO.

**Deployed.** Attach the policy above to the task/instance role and set no AWS
credentials in the environment at all. `BEDROCK_REGION` is the only AWS variable
the app needs.

---

## 5. Environment variables

```bash
LLM_PROVIDER=bedrock
LLM_MODEL=claude-sonnet-5          # "anthropic." prefix added automatically
BEDROCK_REGION=us-east-1           # falls back to AWS_REGION when unset
```

`ANTHROPIC_API_KEY` is unused on this path and can be removed.

`LLM_PROVIDER=bedrock` has **no keyless fallback to the stub provider**, unlike
`anthropic`. AWS credentials resolve asynchronously through the provider chain,
so the app can't tell at boot whether they'll work — it would rather surface a
real auth error than quietly serve canned text. Use `LLM_PROVIDER=stub` when you
want the keyless path.

---

## 6. Embeddings — the one real decision

**You can keep OpenAI embeddings while running the agent on Bedrock.** They are
independent providers, and mixing them is a perfectly reasonable interim state.
If you do, skip this section entirely; nothing changes.

If you want embeddings on Bedrock too, there's a wrinkle: **Bedrock has no
current-generation 1536-dimension embedding model**, which is what
`doc_chunks.embedding vector(1536)` was sized for.

| Option | Model | Dims | Migration needed? |
|---|---|---|---|
| **Recommended** | `amazon.titan-embed-text-v2:0` | 1024 | Yes — column resize + corpus re-seed |
| Zero-migration | `amazon.titan-embed-text-v1` | 1536 | No |
| Status quo | OpenAI `text-embedding-3-small` | 1536 | No |

Titan v2 is the current generation and is cheaper and better than v1; v1 exists
here as an escape hatch if you'd rather not touch the schema right now.

### Switching to Titan v2

```bash
EMBEDDING_PROVIDER=bedrock
EMBEDDING_MODEL=amazon.titan-embed-text-v2:0
EMBEDDING_DIMENSIONS=1024
```

Then resize the column and rebuild the corpus:

```bash
npm run embeddings:sync && npm run seed:corpus
```

**Use `embeddings:sync`, not `migrate`, for this.** The `SyncEmbeddingDimension`
migration handles a *fresh* database correctly, but TypeORM records a migration
as executed exactly once — so on any database where it has already run,
`npm run migrate` reports "No migrations are pending" and silently leaves the
column at its old width. A config-driven migration cannot also be a repeatable
one. `embeddings:sync` is idempotent and reconciles
`doc_chunks.embedding` to `EMBEDDING_DIMENSIONS` whenever you change it.

⚠️ **When it does act, it deletes every row in `doc_chunks`.** This is
unavoidable: pgvector can't resize a column with rows of the old width, and
vectors from a different embedding model aren't comparable to new ones anyway.
`doc_chunks` is derived data rebuilt by `seed:corpus` — no user-owned data is
touched — but re-seed before serving traffic or retrieval returns nothing.

### Why not Cohere

Cohere Embed v3 on Bedrock is a strong retrieval model, but it distinguishes
`search_document` from `search_query` inputs, and the `EmbeddingProvider`
interface has no way to express that. Wiring it up with a fixed input type would
quietly degrade query-side retrieval quality, so it's deliberately not included.
Adding it means threading an input-type argument through the interface, the
corpus indexer, and the retrieval service.

---

## 7. The rest of the AWS footprint

Bedrock only replaces the LLM call. The app still needs:

| Component | AWS service | Notes |
|---|---|---|
| Postgres + pgvector | **RDS for PostgreSQL 16** (or Aurora) | `CREATE EXTENSION vector` — supported on RDS PG 15.2+. Set `DATABASE_URL`. |
| Redis (BullMQ) | **ElastiCache for Redis** | Cluster mode **off** — BullMQ needs a single logical keyspace. Set `REDIS_URL`. |
| Raw CAS PDFs | **S3** | Bucket per `S3_BUCKET`, `S3_REGION`. Leave `S3_ENDPOINT` unset — it's the MinIO switch, and setting it also disables SSE-S3. |
| API + worker | **ECS Fargate** (or App Runner / EC2) | Two services from the one image: default `CMD` for the API, override to `node apps/api/dist/worker.js` with `RUN_WORKER_INLINE=false` for the worker. |
| Web | **Amplify / Vercel / ECS** | Next.js 16; set `WEB_ORIGIN` on the API to its URL for CORS. |

### S3 lifecycle rule (required — FR-08)

Raw statements must be deleted after 24 hours. There's a scheduled sweep in the
app, but the bucket rule is the backstop:

```json
{
  "Rules": [
    {
      "ID": "expire-raw-statements-24h",
      "Status": "Enabled",
      "Filter": { "Prefix": "" },
      "Expiration": { "Days": 1 }
    }
  ]
}
```

S3's minimum expiration granularity is 1 day, so this fires within 24–48h; the
in-app sweep is what enforces the actual 24-hour bound.

### Secrets, and one that will stop your boot

Put `DATABASE_URL`, `PASSWORD_PRIVATE_KEY` and any provider keys in **Secrets
Manager** (or SSM Parameter Store) and reference them from the task definition's
`secrets` block — not `environment`, which is readable by anyone with
`ecs:DescribeTaskDefinition`.

`PASSWORD_PUBLIC_KEY` / `PASSWORD_PRIVATE_KEY` are **required** once
`NODE_ENV=production`, which the Dockerfile sets. The API refuses to start
without them, deliberately: the fallback keypair is per-process, so with two or
more tasks a browser that fetched the public key from one gets
`Could not read the encrypted password` from another — intermittently, in a way
no single-instance test reproduces. Generate one pair and share it across tasks:

```bash
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out priv.pem && openssl pkey -in priv.pem -pubout -out pub.pem
```

Store both PEMs as secrets. Rotating them invalidates public keys held by open
browser tabs, so roll during a quiet window; a reload recovers.

### IAM for S3

Add to the same task role:

```json
{
  "Effect": "Allow",
  "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
  "Resource": "arn:aws:s3:::portfolio-gpt-statements/*"
}
```

`ServerSideEncryption: AES256` is set on every upload, so a bucket policy
requiring encryption won't reject writes.

---

## 8. Verify

```bash
# 1. Model access + IAM, independent of the app
aws bedrock list-foundation-models --region "$BEDROCK_REGION" \
  --by-provider anthropic --query 'modelSummaries[].modelId' --output table
```

```bash
# 2. App-level: confirms which transport is actually live
curl -s localhost:3001/api/health
```

Expect `{"db":"up","redis":"up","s3":"up","llm":"up","llmProvider":"bedrock"}`.
`llmProvider` is reported because an unset `LLM_PROVIDER` silently means the
direct Anthropic API — this is how you catch a deploy that didn't pick up its config.

Note `llm: "up"` only asserts that a region is resolvable. Credential and model-access
failures surface on the first real request, not here.

```bash
# 3. End to end, through the agent loop
npm run eval
```

The scorecard records `provider` and `embedder`, and the CI gate compares each run
against the previous baseline **for the same provider** — so your first Bedrock run
establishes its own baseline rather than being judged against Anthropic-API numbers.

### Common failures

| Symptom | Cause |
|---|---|
| **`AccessDeniedException: … INVALID_PAYMENT_INSTRUMENT`** | **The account has no valid payment method.** Every Anthropic model on Bedrock is billed through an AWS Marketplace subscription, which needs one; Amazon's own models (Nova, Titan) are billed directly and keep working, so the account looks half-broken rather than unpaid. Fix under **Billing → Payment preferences**, not under Model access. This is the true cause behind most of the rows below. |
| **`404 not_found_error: The model 'anthropic.claude-…' does not exist`** | Usually a bare model id where an **inference profile** was required — Claude is generally reachable only as `global.anthropic.…` or `apac.anthropic.…`. `list-foundation-models` and `get-foundation-model-availability` both describe *base* models and will report NOT_AVAILABLE for a model you can actually invoke through its profile. Run `aws bedrock list-inference-profiles` — that is the list that matters. |
| `AccessDeniedException` on invoke | IAM policy missing, or its ARN names a different region than the call |
| `No AWS region or base URL found` at boot | `BEDROCK_REGION` and `AWS_REGION` both unset |
| `ValidationException` naming the model | Model id wrong for the region, or that model isn't offered there |
| `expected 1024 dimensions, not 1536` from Postgres | `EMBEDDING_DIMENSIONS` changed without running `npm run embeddings:sync` |
| `EMBEDDING_DIMENSIONS` changed but `migrate` says "No migrations are pending" | Expected — the migration already ran once. Use `npm run embeddings:sync` |
| Retrieval returns nothing after migrating | Column resized but corpus not rebuilt — run `npm run seed:corpus` |
| Credentials work locally, fail in ECS | Task role missing the policy; task role ≠ task *execution* role |
| Boot fails on `PASSWORD_PUBLIC_KEY / PASSWORD_PRIVATE_KEY are required` | Working as intended under `NODE_ENV=production` — generate and inject a stable pair (above) |
| `Could not read the encrypted password`, intermittently | Two or more instances with different keypairs, or a browser tab holding a key from before a restart |

---

## What changed in the code

> **Updated for AD-24.** The agent loop is now a LangGraph `StateGraph` and the
> `AgentProvider` interface is gone. Bedrock still uses the Mantle endpoint: the
> `AnthropicBedrockMantle` client is injected into `ChatAnthropic` via its
> `createClient` hook, so everything below about model access, IAM, credentials
> and regions is unchanged. `ChatBedrockConverse` is deliberately not used (AD-25).

| File | Change |
|---|---|
| `agent/models/chat-model.ts` | Chat-model factory. Bedrock injects `AnthropicBedrockMantle` through `ChatAnthropic`'s `createClient`; also owns `resolveLlmProviderName()`, the one selection rule shared with the eval harness |
| `agent/models/stub-chat-model.ts` | Keyless `BaseChatModel` for dev/CI, with the keyword tool routing the old stub provider had |
| `agent/graph/agent.graph.ts` | The loop: model + tools nodes, iteration cap, abort, truncated-argument handling |
| `agent/agent.module.ts` | `LLM_PROVIDER` selection behind the `CHAT_MODEL` token |
| `embedding/providers/bedrock.embedding.ts` | New. Titan v1/v2 via `bedrock-runtime`, bounded fan-out, dimension guard |
| `embedding/providers/embedding.provider.ts` | `EMBEDDING_DIMENSIONS` is config; `resolveEmbeddingProviderName()` |
| `database/migrations/*-sync-embedding-dimension.ts` | New. Reconciles the pgvector column to the configured width |
| `health/health.controller.ts` | Bedrock-aware `llm` status, plus `llmProvider` |
| `eval/run.ts` | Uses the shared resolvers instead of its own copy of the rules |

Clients are constructed lazily. Nest instantiates every provider class regardless
of which one is selected, and the Mantle client throws without a region — eager
construction would have broken boot for keyless dev and CI runs.
