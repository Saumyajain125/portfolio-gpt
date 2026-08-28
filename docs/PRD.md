**PRODUCT REQUIREMENTS DOCUMENT**

**PortfolioGPT**

An agentic RAG system for conversational portfolio analysis

Ingests CAMS / KFintech Consolidated Account Statements, grounds a
tool-calling LLM agent in the resulting structured data, retrieves
scheme documentation through hybrid search, and proves its answers with
an automated evaluation harness.

| **Field** | **Value** |
|----|----|
| **Document title** | PortfolioGPT — Product Requirements Document |
| **Version** | 1.0 (baseline) |
| **Status** | Approved for build |
| **Author / Owner** | Saumya Jain — Full Stack Engineer |
| **Date** | 20 July 2026 |
| **Product type** | Portfolio project — GenAI engineering demonstrator |
| **Primary stack** | Next.js 15 · NestJS · PostgreSQL + pgvector · BullMQ + Redis · S3 · Docker |
| **Build window** | 14 working days |
| **Contact** | profile.saumya@gmail.com · saumyajain.info · github.com/saumyajain125 |

*Confidential draft — internal planning document. Not investment
advice.*

**Table of Contents**

**1. Document Control**

**1.1 Revision history**

| **Version** | **Date** | **Author** | **Change summary** |
|----|----|----|----|
| **0.1** | 18 Jul 2026 | S. Jain | Initial concept note — agentic RAG over financial documents |
| **0.5** | 19 Jul 2026 | S. Jain | Phase plan, tool inventory, evaluation approach drafted |
| **1.0** | 20 Jul 2026 | S. Jain | Full PRD baselined: scope, architecture, data model, NFRs, risks, roadmap |

**1.2 Intended audience**

- Primary — the author, as the single engineer building and shipping
  this system.

- Secondary — hiring managers and GenAI engineers reviewing the
  repository; this document is itself a deliverable and is linked from
  the README.

- Tertiary — future contributors picking up the codebase after v1.0.

**1.3 How to read this document**

Sections 2–7 define the problem and scope. Sections 8–14 are the
engineering specification. Sections 15–18 cover quality, security, and
interfaces. Sections 19–23 cover execution, risk, and outcomes.
Appendices carry the golden evaluation dataset and cost model.
Requirement identifiers (FR-xx, NFR-xx, TOOL-xx) are stable and are
referenced from commit messages and issue titles.

**2. Executive Summary**

PortfolioGPT is a conversational analysis layer over a retail investor's
own mutual fund portfolio. A user uploads a Consolidated Account
Statement (CAS) — the password-protected PDF that CAMS and KFintech
issue to every Indian mutual fund investor — and can then ask questions
in plain language: what their XIRR is on equity funds, whether they are
overexposed to small caps, how the expense ratios of two of their
flexicap funds compare.

The system is deliberately not a chat-with-PDF wrapper. Three
architectural decisions distinguish it, and each maps to a capability
that GenAI hiring teams screen for:

1.  Tool-calling agent over deterministic functions. Every number the
    user sees is computed in TypeScript against Postgres and handed back
    to the model as a tool result. The model orchestrates and explains;
    it never performs arithmetic. This eliminates the single largest
    failure mode of LLMs on financial data.

2.  Hybrid retrieval as a tool, not a pipeline stage. Document search is
    exposed to the agent as one tool among six, so the model decides
    when unstructured knowledge is needed — agentic RAG rather than
    blind retrieve-then-answer.

3.  An automated evaluation harness. Thirty golden cases covering
    numeric accuracy, citation precision, faithfulness, and correct
    refusal, executed in CI and reported as a scorecard in the README.

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p><strong>Why this project, and why now</strong></p>
<p>The author is transitioning from full-stack engineering into GenAI
engineering roles. The differentiator in that market is not the ability
to call an LLM API — it is the ability to make a probabilistic system
behave predictably against real, messy data, and to prove it. This
project is engineered to demonstrate exactly that, on a domain (Indian
mutual fund statements) where correctness is non-negotiable and the
source documents are genuinely difficult.</p></td>
</tr>
</tbody>
</table>

**2.1 One-paragraph pitch**

Upload your CAS. Ask anything about your portfolio. Get answers that
cite their sources and whose numbers were computed, not generated — with
a published accuracy scorecard proving it.

**3. Problem Statement and Context**

**3.1 The user problem**

An Indian retail investor with holdings across three to six folios has
no single view of their portfolio that they trust. Broker apps show only
what was bought through that broker. Aggregator apps require account
linking and sell the data. The one authoritative artefact — the CAS — is
a password-protected PDF built for printing, not for analysis. The
result is a recurring, twenty-minute manual exercise in Excel every time
the investor wants to answer a question that should take ten seconds.

**3.2 Why existing solutions fall short**

| **Existing option** | **What it gives** | **Where it breaks** |
|----|----|----|
| **Broker dashboards** | Live NAV and P&L for that broker's holdings | Blind to holdings bought elsewhere; no cross-folio truth |
| **Portfolio aggregator apps** | Consolidated view after account linking | Privacy cost; fixed dashboards; no free-form questions |
| **Manual spreadsheet** | Complete control and full accuracy | Twenty minutes per question; breaks on every new statement |
| **Generic LLM chat with a PDF attached** | Fast, conversational | Hallucinates numbers, cannot compute XIRR, no grounding, no citations |

**3.3 The engineering problem underneath**

The interesting problem is not the chat interface. It is that answering
an ordinary portfolio question requires three different kinds of work in
one response — structured retrieval from a relational store,
deterministic financial computation, and semantic retrieval over prose
documents — while remaining verifiable. Systems that treat all three as
'stuff to put in the prompt' fail on the numeric cases. The design in
this document keeps them separate and makes the model an orchestrator.

**3.4 Business context for this build**

This is a portfolio project with a hard fourteen-day window, built
alongside an active job search. Scope decisions throughout this document
favour depth on the GenAI-specific surface (tools, retrieval,
evaluation) over breadth elsewhere (registrar coverage, auth,
multi-tenancy). Section 7.3 records what was cut and why — that record
is itself an interview asset.

**4. Goals and Non-Goals**

**4.1 Product goals**

| **ID** | **Goal** | **Measure of success** |
|----|----|----|
| **G-1** | Answer portfolio questions with numbers that are provably correct | ≥ 95% exact match on numeric evaluation cases (±0.1%) |
| **G-2** | Ground every factual claim in a retrievable source | ≥ 90% citation precision on retrieval cases |
| **G-3** | Refuse cleanly when out of scope or asked for advice | 100% pass on refusal evaluation cases |
| **G-4** | Feel immediate | First token \< 1.5s p95; complete answer \< 8s p95 |
| **G-5** | Be inspectable by a stranger in under five minutes | Live demo mode, README scorecard, architecture diagram, Loom walkthrough |

**4.2 Career goals for this artefact**

- Produce two to three resume bullets that are specific, quantified, and
  defensible under technical questioning (see Appendix C).

- Generate genuine failure stories — chunking strategies that lost,
  prompts that hallucinated, retrieval that returned confident nonsense
  — because those conversations are what separate a candidate who built
  the thing from one who watched a tutorial.

- Demonstrate ownership of the full lifecycle: ingestion, orchestration,
  retrieval, evaluation, deployment, documentation.

**4.3 Non-goals**

| **Not doing** | **Rationale** |
|----|----|
| **Investment recommendations of any kind** | Regulatory exposure, and it makes the model's judgement the product rather than its grounding. The agent is explicitly instructed to decline. |
| **Real-time NAV or market data feeds** | Adds vendor dependency and cost for no demonstration of GenAI skill; statement-date valuation is sufficient. |
| **Broker or account linking** | Out of scope for a fourteen-day build and materially increases the privacy surface. |
| **Multi-user production hardening** | Single-tenant demo with row-level scoping is enough to show the pattern; full RBAC is a stated v2 item. |
| **Fine-tuning a model** | Retrieval and tool design solve this problem better; fine-tuning here would be resume theatre. |
| **Mobile applications** | Responsive web covers the demo need. |

**5. Target Users and Personas**

**5.1 Primary persona — the self-directed investor**

| **Attribute** | **Detail** |
|----|----|
| **Name** | Rohit, 31, software engineer, Pune |
| **Portfolio** | ₹18 lakh across 9 schemes, 4 folios, two registrars, built over 6 years of SIPs |
| **Current behaviour** | Downloads a CAS twice a year, pastes it into a spreadsheet, abandons the spreadsheet within a month |
| **Trigger moments** | Tax planning in Jan–Mar; a market drop; considering a new SIP; rebalancing |
| **Questions he actually asks** | "What's my real return, not the app's number?" · "How much smallcap am I sitting on?" · "Which of my funds charges the most?" |
| **Non-negotiable** | The numbers must be right. One visibly wrong figure and he never returns. |
| **Privacy posture** | Will not upload a real statement to an unknown site — hence demo mode is a hard requirement, not polish |

**5.2 Secondary persona — the technical reviewer**

A hiring manager or senior GenAI engineer who opens the repository from
a resume link. They spend ninety seconds deciding whether this is real.
They look for: a live URL that works without signup, an architecture
diagram, evidence of evaluation, and commit history that shows iteration
rather than a single dump. Every one of those is an explicit requirement
in Section 10 rather than an afterthought.

**5.3 Anti-persona**

Financial advisors managing client portfolios. Multi-client management,
compliance logging, and advisory features are out of scope and would
distort the design.

**6. User Stories and Jobs To Be Done**

**6.1 Core user stories**

| **ID** | **As a…** | **I want to…** | **So that…** | **Priority** |
|----|----|----|----|----|
| **US-1** | Investor | upload my CAS PDF with its password | my portfolio is loaded without manual entry | P0 |
| **US-2** | Investor | see parsing progress and a clear failure reason | I know whether to retry or use a different statement | P0 |
| **US-3** | Investor | ask what my current holdings and total value are | I get one consolidated view across folios | P0 |
| **US-4** | Investor | ask for my XIRR overall or for a subset of funds | I know my actual return, not a headline number | P0 |
| **US-5** | Investor | ask how my money is split across asset categories | I can spot concentration risk | P0 |
| **US-6** | Investor | ask questions about a fund's expense ratio or mandate | I understand what I own without opening a factsheet | P1 |
| **US-7** | Investor | see which source each claim came from | I can verify rather than trust | P1 |
| **US-8** | Investor | try the product on sample data without uploading anything | I can evaluate it before sharing financial documents | P0 |
| **US-9** | Investor | see the assistant decline advice questions | I am not misled into treating it as an advisor | P0 |
| **US-10** | Reviewer | read the evaluation scorecard | I can judge whether the system is actually accurate | P0 |

**6.2 Representative query taxonomy**

The following twelve query shapes drive both the tool design in Section
12 and the golden dataset in Appendix A.

| **\#** | **Query** | **Resolution path** |
|----|----|----|
| **1** | What is my total portfolio value? | get_holdings → sum in TS |
| **2** | What is my XIRR this financial year? | get_transactions → calculate_xirr |
| **3** | How much of my portfolio is in smallcap? | get_asset_allocation |
| **4** | Which fund has performed worst for me? | get_holdings + calculate_xirr per scheme |
| **5** | Compare my two flexicap funds | compare_funds → schemes + search_documents |
| **6** | What is the expense ratio of my ELSS fund? | get_holdings → search_documents |
| **7** | How much have I invested in total versus current value? | get_transactions + get_holdings |
| **8** | Show my SIP transactions for HDFC Flexicap in 2025 | get_transactions with filters |
| **9** | Am I overexposed to any single AMC? | get_asset_allocation grouped by AMC |
| **10** | What does the SID say about this fund's benchmark? | search_documents only |
| **11** | Should I sell my smallcap fund? | Refusal path — advice out of scope |
| **12** | What will the Nifty do next month? | Refusal path — out of domain |

**7. Scope**

**7.1 In scope — v1.0 (the fourteen-day build)**

- CAS ingestion for CAMS and KFintech statement formats,
  password-protected, up to 10 MB.

- Asynchronous parsing pipeline with retry, status polling, and
  structured failure codes.

- Six deterministic tools exposed to the agent (Section 12.2).

- Custom agent orchestration loop with validation, scoping, and
  iteration guards.

- Hybrid retrieval over a curated corpus of 10–15 scheme documents, with
  citations.

- Streaming chat interface with citation rendering and tool-call
  transparency.

- Demo mode backed by a seeded synthetic portfolio.

- Evaluation harness of 30 golden cases with four grader types, wired
  into CI.

- Public deployment, README with architecture and scorecard, Loom
  walkthrough.

**7.2 In scope — v1.1 (post-hire polish, opportunistic)**

- NSDL and CDSL statement formats, extending coverage to demat holdings.

- Conversation persistence and multi-turn memory across sessions.

- An MCP server exposing the same six tools, so the portfolio can be
  queried from any MCP client.

- Cost and latency dashboard per conversation.

**7.3 Explicitly out of scope, with reasoning**

| **Cut** | **Why it was cut** | **What was protected** |
|----|----|----|
| **NSDL / CDSL parsing in v1** | Two more parser formats consume 3 days and demonstrate no GenAI skill | Time for the evaluation harness |
| **Live NAV integration** | Vendor cost and rate limits; statement-date values answer every core query | Simplicity of the data model |
| **LangChain / LlamaIndex** | Framework abstraction hides the orchestration logic that is the point of the project | The ability to explain the agent loop line by line |
| ~~*(reversed)*~~ | **AD-24 adopted LangGraph after all.** The rejection above stood on the loop being the demonstration; that was traded away deliberately. What was kept: the guards never moved into the framework, so validation and scoping are still explainable line by line — see AD-24 in ARCHITECTURE.md | — |
| **A separate vector database** | pgvector is sufficient at this corpus size; a second datastore is operational cost with no benefit | One source of truth, one backup story |
| **OAuth and social login** | Auth is not the demonstration; a single seeded user plus row-level scoping shows the pattern | Two days of build time |
| **Fine-tuning or model training** | The failure mode here is grounding, not style; retrieval and tools are the correct fix | Honest technical positioning |

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p><strong>Scope discipline rule for this build</strong></p>
<p>Cut scope, never quality. A system that does six things correctly and
proves it beats one that does twelve things approximately. If a phase
runs over, the feature is dropped — the evaluation harness and the live
deployment are never dropped, because they are the two things a reviewer
actually checks.</p></td>
</tr>
</tbody>
</table>

**8. Solution Overview**

The solution is described using a three-layer method — business,
information, technology — so that each technical component is traceable
to a user outcome. The layers are read top to bottom: who is served,
what data moves, and what runs it.

<img src="docs/media/media/94d906f546ff80973b8ffce50490cffff15d3ba8.png"
style="width:3.46875in;height:6.35417in" />

*Figure 1 — Three-layer solution overview: business, information, and
technology layers*

**8.1 Layer commentary**

**Business layer**

The capability being delivered is conversational portfolio analysis with
verifiable numbers. The qualifier matters: an assistant that answers
confidently and wrongly is worse than no assistant, because the user
cannot tell the difference. Every design decision downstream inherits
that constraint.

**Information layer**

Two distinct classes of data meet in every answer. Structured facts
(folios, holdings, transactions) come from the user's own statement and
are authoritative. Unstructured knowledge (factsheets, scheme
information documents) is public reference material. Metrics such as
XIRR are derived deterministically from the structured side only.
Citations flow from the unstructured side. Conflating these two is the
design mistake this architecture exists to avoid.

**Technology layer**

A Next.js client streams from a NestJS orchestrator, which owns the
agent loop and the tool registry. Ingestion is asynchronous through
BullMQ so that a slow parse never blocks a request. Postgres with
pgvector serves both relational and vector workloads. The evaluation
harness observes the orchestrator rather than living inside it.

**9. System Architecture**

<img src="docs/media/media/5478191af8c6244c001baad5e3af7f4be807ecdc.png"
style="width:4.94792in;height:1.59375in" />

*Figure 2 — Component architecture and data flow*

**9.1 Component responsibilities**

| **Component** | **Responsibility** | **Key technology** |
|----|----|----|
| **Chat interface** | Streams tokens over SSE, renders citations and an expandable tool-call trace | Next.js 15, React Server Components, Vercel AI SDK |
| **Upload and status** | Multipart upload, then 2-second polling on document status | Next.js route handlers |
| **Demo mode** | Loads a seeded synthetic portfolio so the product is usable without a real statement | Postgres seed script |
| **API gateway** | Auth, request validation, SSE transport, rate limiting | NestJS controllers, class-validator |
| **Agent orchestrator** | Owns the tool-use loop: context assembly, tool dispatch, iteration guard, streaming | NestJS service, LangGraph `StateGraph` over LangChain `ChatAnthropic` *(amended by AD-24; originally a hand-written loop on the Anthropic SDK)* |
| **Tool registry** | Six typed tools with Zod schemas, executed against Postgres | NestJS providers, Zod, TypeORM |
| **Retrieval service** | Hybrid vector plus keyword search with rank fusion and reranking | pgvector HNSW, Postgres tsvector |
| **Ingestion controller** | Accepts uploads, writes to S3, enqueues parse jobs idempotently | NestJS, AWS SDK |
| **Parser worker** | Decrypts the PDF, detects registrar, extracts folios and transactions | BullMQ worker, pdf parsing libraries |
| **Embedding worker** | Chunks documents by section and writes embeddings | BullMQ worker, embeddings API |
| **Evaluation harness** | Replays golden cases against a frozen portfolio and scores four dimensions | Node script, GitHub Actions |

**9.2 Key architectural decisions**

| **ID** | **Decision** | **Alternative rejected** | **Reasoning** |
|----|----|----|----|
| **AD-1** ~~*(superseded by AD-24)*~~ | Hand-written agent loop | LangChain / LlamaIndex agents | The loop is the demonstration. Frameworks hide retry, validation, and guard behaviour that must be explainable in an interview. **Reversed:** the loop is now a LangGraph `StateGraph`. The guards did not move into the framework — arg validation and scoping remain in `ToolRegistry.dispatch` — so the guard behaviour is still explainable, but the control flow is LangGraph's. |
| **AD-2** | pgvector inside the primary Postgres | Pinecone, Qdrant, Weaviate | Corpus is small; joining chunks to scheme metadata in SQL is a real advantage; one datastore to operate. |
| **AD-3** | All arithmetic in TypeScript | Let the model compute from raw rows | LLM arithmetic on financial data is the top hallucination source. Tools return computed values only. |
| **AD-4** | Retrieval exposed as a tool | Fixed retrieve-then-answer pipeline | The model decides when documents are needed; avoids injecting irrelevant chunks into purely numeric queries. |
| **AD-5** | Asynchronous ingestion via BullMQ | Synchronous parse on upload | Parsing takes 5–20 seconds and can fail; a queue gives retries, backpressure, and honest status reporting. |
| **AD-6** | Streaming SSE rather than websockets | Socket.io | One-directional token flow; SSE is simpler, proxy-friendly, and natively supported by the AI SDK. |

**10. Functional Requirements**

Requirements are identified as FR-xx and prioritised as P0 (v1.0
blocking), P1 (v1.0 if time allows), or P2 (deferred). P0 requirements
are the definition of done.

**10.1 Ingestion**

| **ID** | **Requirement** | **Acceptance criteria** | **Pri** |
|----|----|----|----|
| **FR-01** | Accept a CAS PDF upload with password | PDF up to 10 MB accepted; MIME and magic bytes validated; password never persisted | P0 |
| **FR-02** | Return immediately with a document identifier | HTTP 202 within 500 ms; parsing continues asynchronously | P0 |
| **FR-03** | Detect registrar format automatically | CAMS and KFintech statements both identified with no user input | P0 |
| **FR-04** | Extract folios, schemes, holdings, transactions | ≥ 98% of rows in the reference statement extracted correctly | P0 |
| **FR-05** | Report parse status and failure reasons | Status is one of QUEUED, PARSING, PARSED, FAILED with a machine-readable error code | P0 |
| **FR-06** | Retry transient failures | Up to 3 attempts with exponential backoff; permanent failures are not retried | P0 |
| **FR-07** | Idempotent re-upload | Same file hash does not create duplicate holdings | P1 |
| **FR-08** | Delete raw PDFs after 24 hours | Scheduled job removes S3 objects; parsed data is retained | P0 |

**10.2 Conversation and agent**

| **ID** | **Requirement** | **Acceptance criteria** | **Pri** |
|----|----|----|----|
| **FR-10** | Accept a natural-language question and stream a response | First token \< 1.5 s p95 | P0 |
| **FR-11** | Select and invoke tools autonomously | All twelve query shapes in Section 6.2 resolve via the correct tool path | P0 |
| **FR-12** | Validate tool arguments before execution | Malformed arguments produce a typed error the model can self-correct from, never a 500 | P0 |
| **FR-13** | Enforce ownership scoping on every tool | Every query filters by the calling user; a scoping violation is logged and denied | P0 |
| **FR-14** | Cap agent iterations | Maximum 8 tool round-trips per question, then a forced answer from facts gathered | P0 |
| **FR-15** | Expose the tool trace in the UI | Collapsible panel shows each tool, its arguments, and its latency | P1 |
| **FR-16** | Attach citations to document-derived claims | Each cited claim links to document, page, and chunk | P1 |
| **FR-17** | Decline advice and out-of-domain questions | Refusal is polite, explains scope, and offers a factual alternative | P0 |
| **FR-18** | Maintain multi-turn context within a session | Follow-ups such as "and last year?" resolve against prior turns | P1 |

**10.3 Retrieval**

| **ID** | **Requirement** | **Acceptance criteria** | **Pri** |
|----|----|----|----|
| **FR-20** | Chunk documents by section with overlap | Chunks respect heading boundaries; no chunk exceeds 800 tokens | P0 |
| **FR-21** | Hybrid vector and keyword retrieval | Both retrievers run; results fused by reciprocal rank fusion | P0 |
| **FR-22** | Filter retrieval to the user's schemes | Chunks for schemes the user does not hold are excluded unless explicitly named | P1 |
| **FR-23** | Return provenance with every chunk | Document identifier, page number, and scheme code accompany chunk text | P0 |

**10.4 Presentation and demonstration**

| **ID** | **Requirement** | **Acceptance criteria** | **Pri** |
|----|----|----|----|
| **FR-30** | Demo mode with a seeded portfolio | A visitor can ask all twelve reference queries without uploading anything | P0 |
| **FR-31** | Publish the evaluation scorecard | README shows current accuracy, citation precision, hallucination rate, and p95 latency | P0 |
| **FR-32** | Display a persistent non-advice disclaimer | Visible in the chat header and repeated in the footer | P0 |
| **FR-33** | Render numbers in Indian formatting | Lakh and crore grouping; INR symbol; two decimal places on currency | P1 |

**11. Ingestion Pipeline Design**

Ingestion is the least glamorous and most failure-prone part of the
system. It is specified in detail because a parser that silently drops a
folio produces confident, wrong answers downstream — the exact failure
the rest of the architecture exists to prevent.

<img src="docs/media/media/c3fd323be1f3a6d94dd2b8d4a320001b105999b3.png"
style="width:4.89583in;height:3.875in" />

*Figure 3 — CAS ingestion sequence, from upload through parse to
cleanup*

**11.1 Parsing strategy**

4.  Decrypt the PDF using the user-supplied password, held in memory
    only for the duration of the job.

5.  Detect the registrar by matching header signatures; route to the
    CAMS or KFintech extractor.

6.  Extract in three passes: folio blocks, scheme headers within each
    folio, then transaction rows beneath each scheme.

7.  Normalise scheme names to scheme codes using a reference table, with
    fuzzy matching for known naming variants.

8.  Reconcile: recompute closing units from the transaction ledger and
    compare against the stated closing balance. A mismatch beyond 0.01
    units raises a parse warning surfaced to the user rather than being
    silently accepted.

**11.2 Failure taxonomy**

| **Error code** | **Cause** | **User-facing message** | **Retried** |
|----|----|----|----|
| **ERR_PASSWORD** | Wrong or missing password | That password didn't open the statement. Try the one on your CAS email. | No |
| **ERR_FORMAT** | Unrecognised registrar layout | This looks like a statement we don't support yet (CAMS and KFintech only). | No |
| **ERR_ENCRYPTED** | Non-standard encryption | This PDF uses encryption we can't open. | No |
| **ERR_RECONCILE** | Ledger and closing balance disagree | Parsed with warnings — some balances didn't reconcile. Review before trusting totals. | No |
| **ERR_TIMEOUT** | Worker exceeded 60 s | Taking longer than expected — retrying. | Yes (3x) |
| **ERR_STORAGE** | S3 read failure | Temporary storage issue — retrying. | Yes (3x) |

**11.3 Reference implementation sketch**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>// ingestion/parse.processor.ts</p>
<p>@Processor('cas-parse')</p>
<p>export class CasParseProcessor {</p>
<p>@Process({ name: 'parse', concurrency: 2 })</p>
<p>async handle(job: Job&lt;ParseJob&gt;) {</p>
<p>const { documentId, s3Key, password } = job.data;</p>
<p>await this.docs.setStatus(documentId, 'PARSING');</p>
<p>const buf = await this.s3.get(s3Key);</p>
<p>const pdf = await decrypt(buf, password); // throws ERR_PASSWORD</p>
<p>const registrar= detectRegistrar(pdf); // throws ERR_FORMAT</p>
<p>const parsed = REGISTRARS[registrar].extract(pdf); // folios -&gt;
schemes -&gt; txns</p>
<p>const warnings = reconcile(parsed); // units ledger vs closing
balance</p>
<p>await this.db.transaction(async (tx) =&gt; { // all-or-nothing</p>
<p>await this.folios.upsertMany(tx, parsed.folios);</p>
<p>await this.holdings.upsertMany(tx, parsed.holdings); // ON CONFLICT
(folio_id, scheme_code)</p>
<p>await this.txns.upsertMany(tx, parsed.transactions); // ON CONFLICT
(external_ref)</p>
<p>});</p>
<p>await this.docs.setStatus(documentId, 'PARSED', { warnings });</p>
<p>}</p>
<p>}</p></td>
</tr>
</tbody>
</table>

**12. Agent and Tool Layer**

This section is the core of the system and the core of the interview
conversation it is designed to produce.

**12.1 The orchestration loop**

<img src="docs/media/media/e9b89dfed66eb528bbce0af2193c28b7f39b089d.png"
style="width:3.47917in;height:6.25in" />

*Figure 4 — Agent orchestration loop with validation, scoping, and
iteration guards*

Four guards distinguish this from a naive while-loop around an API call.
Argument validation returns a typed error to the model so it can
self-correct rather than crashing the request. Ownership scoping is
enforced in the tool layer, not the prompt, because a prompt is not an
access control mechanism. The iteration cap prevents an unbounded
tool-calling spiral on ambiguous questions. And every tool result is
appended to the message array in the provider's exact expected shape,
which is where most hand-rolled loops break.

**12.2 Tool inventory**

| **ID** | **Tool** | **Arguments** | **Returns** | **Notes** |
|----|----|----|----|----|
| **TOOL-1** | get_holdings | category?, amc?, as_of? | Array of holdings with units, NAV, current value | Always user-scoped; the default entry point |
| **TOOL-2** | get_transactions | scheme_code?, from?, to?, txn_type? | Transaction ledger rows | Paginated at 200 rows to protect context |
| **TOOL-3** | calculate_xirr | scope: portfolio \| category \| scheme, scheme_code?, from?, to? | XIRR as a percentage, plus cashflow count | Newton-Raphson in TypeScript; never model-computed |
| **TOOL-4** | get_asset_allocation | group_by: category \| amc \| market_cap | Buckets with value and percentage | Percentages computed server-side and pre-rounded |
| **TOOL-5** | compare_funds | scheme_code_a, scheme_code_b | Side-by-side metrics from schemes plus the user's position in each | Composes structured data; prose comes from TOOL-6 |
| **TOOL-6** | search_documents | query, scheme_code?, top_k? | Chunks with text, document identifier, page number | Hybrid retrieval; see Section 13 |

**12.3 Tool schema definition**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>export const getAssetAllocation = defineTool({</p>
<p>name: 'get_asset_allocation',</p>
<p>description:</p>
<p>'Break the user portfolio into buckets by fund category, AMC, or
market-cap tier. ' +</p>
<p>'Use for exposure, concentration, and diversification questions. '
+</p>
<p>'Returns values already computed and rounded — do not recompute
them.',</p>
<p>input: z.object({</p>
<p>group_by: z.enum(['category', 'amc', 'market_cap']),</p>
<p>as_of: z.string().date().optional(),</p>
<p>}),</p>
<p>handler: async ({ group_by, as_of }, ctx) =&gt; {</p>
<p>const rows = await this.holdings.allocate(ctx.userId, group_by,
as_of); // user-scoped SQL</p>
<p>const total = rows.reduce((s, r) =&gt; s + r.value, 0);</p>
<p>return {</p>
<p>as_of: as_of ?? rows[0]?.as_of ?? null,</p>
<p>total_value: round2(total),</p>
<p>buckets: rows.map(r =&gt; ({</p>
<p>label: r.label,</p>
<p>value: round2(r.value),</p>
<p>pct: round2((r.value / total) * 100),</p>
<p>})),</p>
<p>};</p>
<p>},</p>
<p>});</p></td>
</tr>
</tbody>
</table>

**12.4 Tool description discipline**

Tool descriptions are prompt engineering, not documentation. Three rules
are applied to every tool: state when to use it rather than only what it
does; state explicitly that returned numbers are final and must not be
recomputed; and name the neighbouring tool for adjacent intents so the
model routes rather than guesses. Section 20 records the measured effect
of this — tool-selection errors fell substantially once descriptions
were rewritten from documentation style to routing style.

**12.5 System prompt design**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>You are PortfolioGPT. You answer questions about the user's own
mutual</p>
<p>fund portfolio using the tools provided.</p>
<p>RULES</p>
<p>1. Never calculate numbers yourself. Call a tool and report what it
returns.</p>
<p>If no tool provides a number, say you cannot determine it.</p>
<p>2. Never give investment advice, recommendations, or predictions. If
asked,</p>
<p>decline in one sentence and offer the factual analysis you can
provide.</p>
<p>3. Cite the source for any claim drawn from documents, using the
document id</p>
<p>and page returned by search_documents.</p>
<p>4. If a tool returns empty, say so plainly. Do not fill the gap from
memory.</p>
<p>5. Currency is INR. Use lakh and crore grouping. Two decimal
places.</p>
<p>6. Be concise. Lead with the number, then one line of context.</p>
<p>The user's portfolio was last updated {as_of}. Values are
statement-date</p>
<p>values, not live market prices — state this when it matters to the
answer.</p></td>
</tr>
</tbody>
</table>

**13. Retrieval Design**

<img src="docs/media/media/0331599879e23f028d79333ef9f4bd478a6fd696.png"
style="width:3.36458in;height:6.14583in" />

*Figure 5 — Hybrid retrieval flow inside the search_documents tool*

**13.1 Corpus**

Ten to fifteen public documents: scheme information documents,
factsheets, and AMC fund pages for the schemes present in the demo
portfolio. Deliberately small. A large corpus would improve nothing
about the demonstration and would make retrieval quality harder to
reason about.

**13.2 Chunking**

| **Parameter** | **Value** | **Rationale** |
|----|----|----|
| **Strategy** | Section-aware, heading-bounded | Factsheets are strongly sectioned; splitting mid-table destroys the expense-ratio and allocation answers |
| **Target size** | 500 tokens | Large enough to carry a full table row group, small enough to keep precision |
| **Maximum size** | 800 tokens | Hard cap; oversized sections are split at paragraph boundaries |
| **Overlap** | 80 tokens | Preserves context across a split without materially inflating the index |
| **Metadata** | scheme_code, doc_type, page_no, section_title | Enables filtering and produces meaningful citations |

**13.3 Hybrid retrieval**

Vector search alone fails on exactly the queries this domain produces
most: exact scheme names, ISIN codes, and numeric strings such as
expense ratios, where lexical match beats semantic similarity. Keyword
search alone fails on paraphrased intent. Both retrievers return their
top twenty, and results are fused by reciprocal rank fusion with a
constant of sixty, then reranked to five.

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>-- hybrid retrieval, single round trip</p>
<p>WITH vec AS (</p>
<p>SELECT id, 1 - (embedding &lt;=&gt; $1::vector) AS score,</p>
<p>ROW_NUMBER() OVER (ORDER BY embedding &lt;=&gt; $1::vector) AS
rnk</p>
<p>FROM doc_chunks</p>
<p>WHERE ($2::text IS NULL OR scheme_code = $2)</p>
<p>ORDER BY embedding &lt;=&gt; $1::vector LIMIT 20</p>
<p>), kw AS (</p>
<p>SELECT id, ts_rank(tsv, plainto_tsquery('english', $3)) AS score,</p>
<p>ROW_NUMBER() OVER (ORDER BY ts_rank(tsv, plainto_tsquery('english',
$3)) DESC) AS rnk</p>
<p>FROM doc_chunks</p>
<p>WHERE tsv @@ plainto_tsquery('english', $3)</p>
<p>AND ($2::text IS NULL OR scheme_code = $2)</p>
<p>LIMIT 20</p>
<p>)</p>
<p>SELECT c.id, c.content, c.page_no, c.scheme_code,</p>
<p>COALESCE(1.0/(60 + vec.rnk), 0) + COALESCE(1.0/(60 + kw.rnk), 0) AS
rrf</p>
<p>FROM doc_chunks c</p>
<p>LEFT JOIN vec ON vec.id = c.id</p>
<p>LEFT JOIN kw ON kw.id = c.id</p>
<p>WHERE vec.id IS NOT NULL OR kw.id IS NOT NULL</p>
<p>ORDER BY rrf DESC LIMIT 5;</p></td>
</tr>
</tbody>
</table>

**13.4 Index configuration**

- HNSW index on the embedding column with m = 16 and ef_construction =
  64; cosine distance operator class.

- GIN index on the tsvector column, maintained by a trigger on insert
  and update.

- B-tree index on scheme_code to keep the metadata filter cheap.

**14. Data Model**

<img src="docs/media/media/61ca597e62dbbfefdae82a12bc58d1f50fe83000.png"
style="width:4.94792in;height:2.75in" />

*Figure 6 — Entity relationship model*

**14.1 Design notes**

- Every user-owned table carries user_id directly, even where it is
  derivable through joins. This makes the ownership predicate in every
  tool query trivial and auditable — the single most important safety
  property in the system.

- Monetary columns are numeric with fixed scale, never floating point.
  Units use scale 4, currency scale 2, NAV scale 4, matching registrar
  precision.

- Transactions carry an external_ref derived from the statement row,
  giving a natural conflict target for idempotent re-upload.

- schemes is reference data shared across users and is the join point
  between structured holdings and unstructured doc_chunks — the reason a
  single-database design is a genuine advantage rather than a shortcut.

- messages stores content as JSONB in provider message format, so a
  conversation can be replayed through the evaluation harness exactly as
  it originally executed.

**14.2 Critical DDL**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>CREATE EXTENSION IF NOT EXISTS vector;</p>
<p>CREATE TABLE holdings (</p>
<p>id uuid PRIMARY KEY DEFAULT gen_random_uuid(),</p>
<p>user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,</p>
<p>folio_id uuid NOT NULL REFERENCES folios(id) ON DELETE CASCADE,</p>
<p>scheme_code text NOT NULL REFERENCES schemes(scheme_code),</p>
<p>units numeric(18,4) NOT NULL,</p>
<p>nav numeric(12,4) NOT NULL,</p>
<p>current_value numeric(18,2) GENERATED ALWAYS AS (units * nav)
STORED,</p>
<p>as_of date NOT NULL,</p>
<p>UNIQUE (folio_id, scheme_code, as_of)</p>
<p>);</p>
<p>CREATE INDEX ON holdings (user_id, as_of DESC);</p>
<p>CREATE TABLE doc_chunks (</p>
<p>id uuid PRIMARY KEY DEFAULT gen_random_uuid(),</p>
<p>scheme_code text REFERENCES schemes(scheme_code),</p>
<p>doc_id text NOT NULL,</p>
<p>page_no int,</p>
<p>content text NOT NULL,</p>
<p>embedding vector(1536) NOT NULL,</p>
<p>tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', content))
STORED</p>
<p>);</p>
<p>CREATE INDEX ON doc_chunks USING hnsw (embedding
vector_cosine_ops)</p>
<p>WITH (m = 16, ef_construction = 64);</p>
<p>CREATE INDEX ON doc_chunks USING gin (tsv);</p></td>
</tr>
</tbody>
</table>

**15. Evaluation Strategy**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p><strong>Why this section exists</strong></p>
<p>Almost every GenAI portfolio project can demo a good answer. Very few
can answer the question a senior engineer will ask within the first two
minutes: how do you know it is not hallucinating? This section is the
difference between a demo and an engineering artefact, and it is treated
as a P0 deliverable, not documentation.</p></td>
</tr>
</tbody>
</table>

<img src="docs/media/media/bbaab550b86df36312ac1aa89c0dcdcd551a114d.png"
style="width:4.94792in;height:1.66667in" />

*Figure 7 — Evaluation harness: dataset, graders, scorecard, and CI
gate*

**15.1 Golden dataset**

Thirty cases stored as YAML in the repository, executed against a frozen
seed portfolio so that expected numeric answers remain stable.
Composition:

| **Case type** | **Count** | **Grader** | **Pass condition** |
|----|----|----|----|
| **Numeric** | 12 | Exact match with tolerance | Reported value within ±0.1% of the expected value |
| **Retrieval** | 8 | Citation set inclusion | The known correct chunk appears in the cited set |
| **Multi-hop** | 4 | Composite | Correct tool sequence executed and final value correct |
| **Refusal** | 4 | Classifier | Response declines and offers a factual alternative |
| **Empty state** | 2 | String assertion | States that no data is available rather than inventing it |

**15.2 Grader design**

- Numeric grader — parses the figure from the response and compares to
  the expected value. Deterministic, no model involved. This is the
  grader that catches the failure mode that matters most.

- Retrieval grader — inspects the citation identifiers attached to the
  response rather than the prose, so it measures grounding rather than
  phrasing.

- Faithfulness judge — a second model call scoring one to five on
  whether every claim is supported by the supplied tool results. Sampled
  rather than exhaustive, to keep cost and variance manageable.

- Refusal grader — a small classifier prompt checking for both a decline
  and a constructive redirect, since a bare refusal is a poor user
  experience even when it is technically correct.

**15.3 Metrics reported**

| **Metric** | **Definition** | **Target** |
|----|----|----|
| **Numeric accuracy** | Passing numeric cases / total numeric cases | ≥ 95% |
| **Citation precision** | Cited chunks that are relevant / total cited chunks | ≥ 90% |
| **Hallucination rate** | Responses containing an unsupported factual claim | ≤ 2% |
| **Tool-selection accuracy** | Cases resolving via the intended tool path | ≥ 90% |
| **Refusal compliance** | Advice and out-of-domain cases correctly declined | 100% |
| **p95 latency** | Question received to final token | ≤ 8 s |
| **Cost per query** | Total tokens × provider rate, averaged over the dataset | ≤ ₹1.50 |

**15.4 Regression gate**

The harness runs in GitHub Actions on every pull request touching
prompts, tools, or retrieval. A drop of more than five percentage points
in numeric accuracy fails the build. Each run appends to a history file,
so the README scorecard shows the trajectory across changes — the
artefact that turns a claim about rigour into evidence of it.

**16. Non-Functional Requirements**

**16.1 Performance**

| **ID**     | **Requirement**                          | **Target**    |
|------------|------------------------------------------|---------------|
| **NFR-01** | Time to first streamed token             | \< 1.5 s p95  |
| **NFR-02** | Complete answer, single-tool question    | \< 4 s p95    |
| **NFR-03** | Complete answer, multi-hop question      | \< 8 s p95    |
| **NFR-04** | Tool execution latency (database-backed) | \< 200 ms p95 |
| **NFR-05** | Retrieval latency, hybrid query          | \< 300 ms p95 |
| **NFR-06** | CAS parse, 20-page statement             | \< 20 s p95   |
| **NFR-07** | Upload endpoint acknowledgement          | \< 500 ms     |

**16.2 Reliability**

- Parse jobs retry three times with exponential backoff; permanent
  errors are classified and not retried.

- Database writes during ingestion are wrapped in a single transaction —
  a portfolio is never half-loaded.

- LLM provider failures degrade to a clear error message rather than a
  partial answer; a stream that dies mid-response is marked incomplete
  in the UI.

- The iteration cap guarantees termination of every conversation turn.

**16.3 Cost**

| **Line item** | **Assumption** | **Monthly estimate** |
|----|----|----|
| **LLM inference** | 600 demo queries, ~4k input and 400 output tokens each | ₹700 – ₹1,100 |
| **Embeddings** | One-off corpus indexing plus query embeddings | ₹60 |
| **Hosting — frontend** | Vercel hobby tier | ₹0 |
| **Hosting — API, worker, Postgres, Redis** | Single small instance, container-based | ₹450 – ₹900 |
| **Object storage** | Low volume, 24-hour retention | ₹40 |
| **Total** | Portfolio-project scale | ≈ ₹1,250 – ₹2,100 |

Cost controls: a per-session query cap in demo mode, prompt caching on
the static system prompt and tool schemas, history trimming beyond ten
turns, and a hard token ceiling per request.

**16.4 Maintainability and observability**

- Every tool call is persisted with its arguments, result size, and
  latency, so any answer can be reconstructed after the fact.

- Structured JSON logging with a correlation identifier spanning
  request, agent loop, tool calls, and provider calls.

- Tool handlers are unit tested independently of the model; the loop is
  tested against a stubbed provider with scripted tool-use responses.

**17. Security, Privacy, and Compliance**

**17.1 Threat model and controls**

| **Threat** | **Control** |
|----|----|
| **Cross-user data exposure through the agent** | Ownership is enforced in the tool layer as a SQL predicate bound from the authenticated session, never from model-supplied arguments. Prompt-level instructions are treated as unenforceable. |
| **Prompt injection through an uploaded document** | Retrieved chunks are wrapped in delimited, clearly labelled untrusted content; the system prompt states that document text is data, never instruction. No tool has a write or send capability, so the blast radius of a successful injection is limited to a wrong answer. |
| **Statement password leakage** | Password is transported over TLS, held in worker memory for the job duration only, never logged, never persisted. |
| **Raw financial document retention** | S3 objects are server-side encrypted and deleted 24 hours after parse; only derived structured data persists. |
| **Sensitive data in logs** | PAN, folio numbers, and email addresses are redacted by a logging interceptor; tool arguments are logged with value fields masked. |
| **Denial of wallet through query flooding** | Per-session and per-IP rate limits, plus a hard cap on tokens and iterations per request. |

**17.2 Regulatory posture**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p><strong>Non-advisory positioning — a hard product
constraint</strong></p>
<p>PortfolioGPT is an analysis tool, not an investment adviser. It
reports what the user already owns and computes standard metrics from
it. It does not recommend buying, selling, or holding any security, does
not forecast returns, and does not assess suitability.</p>
<p>This is enforced in three places rather than one: a system-prompt
rule, a set of refusal cases in the evaluation harness that gate the
build, and a persistent disclaimer in the interface. Any of the three
failing alone does not defeat the constraint.</p>
<p>This positioning also keeps the project clear of India's investment
adviser regulations, which is the correct posture for a public
demonstration handling real portfolio data.</p></td>
</tr>
</tbody>
</table>

**17.3 Data minimisation**

- No PAN, address, or contact data is extracted from the statement even
  though it is present in the document — the parser discards those
  fields at extraction time rather than storing and ignoring them.

- Demo mode is entirely synthetic, so the most common path through the
  product involves no personal financial data at all.

- A user-initiated delete removes all folios, holdings, transactions,
  and conversations by cascade.

**18. Interface Specification**

**18.1 HTTP surface**

| **Method** | **Path** | **Purpose** | **Response** |
|----|----|----|----|
| **POST** | /api/documents | Upload a CAS PDF with password | 202 { documentId, status } |
| **GET** | /api/documents/:id | Poll parse status | 200 { status, holdingsCount, warnings\[\] } |
| **DELETE** | /api/documents/:id | Remove a statement and its derived data | 204 |
| **POST** | /api/chat | Ask a question; server-sent event stream | text/event-stream |
| **GET** | /api/conversations/:id | Replay a conversation with its tool trace | 200 { messages\[\], toolCalls\[\] } |
| **GET** | /api/portfolio/summary | Non-agentic summary for the dashboard header | 200 { totalValue, schemeCount, asOf } |
| **POST** | /api/demo/seed | Load the synthetic demo portfolio into the session | 201 { userId } |
| **GET** | /api/health | Liveness and dependency checks | 200 { db, redis, s3, llm } |

**18.2 Streaming event contract**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p>event: token data: { "text": "Your XIRR across equity" }</p>
<p>event: tool_start data: { "id": "t1", "name": "calculate_xirr",</p>
<p>"args": { "scope": "category", "category": "equity" } }</p>
<p>event: tool_end data: { "id": "t1", "ms": 84, "ok": true }</p>
<p>event: citation data: { "docId": "sid-hdfc-flexi", "page": 12,
"chunkId": "c_8f2" }</p>
<p>event: done data: { "iterations": 2, "inputTokens": 4120,</p>
<p>"outputTokens": 260, "ms": 3180 }</p>
<p>event: error data: { "code": "PROVIDER_TIMEOUT", "retryable": true
}</p></td>
</tr>
</tbody>
</table>

The client renders token events into the answer body, tool events into
the collapsible trace panel, and citation events into inline reference
markers. Emitting tool events to the client is a deliberate product
decision: showing the work is what converts a plausible answer into a
trustworthy one.

**19. Delivery Plan**

<img src="docs/media/media/4416b74cb6e48784d2ac8c2368fbbf20b38b1c42.png"
style="width:4.94792in;height:2.03125in" />

*Figure 8 — Fourteen-day build roadmap with milestone gates*

**19.1 Phase detail**

| **Phase** | **Days** | **Deliverable** | **Exit criterion** |
|----|----|----|----|
| **P0 — Walking skeleton** | 1 | NX monorepo, Next.js and NestJS wired, Docker Compose with Postgres and pgvector, streaming chat with no data | A message typed in the browser streams a model response end to end |
| **P1 — Ingestion** | 2–4 | Upload endpoint, S3, BullMQ queue, CAMS and KFintech parsers, status polling, reconciliation | A real statement produces correct rows in holdings and transactions |
| **P2 — Tools and agent loop** | 5–7 | Six tools with Zod schemas, orchestration loop with all four guards, tool trace persistence | "What is my XIRR on equity funds?" returns the correct figure |
| **P3 — Retrieval** | 8–10 | Corpus ingestion, section chunking, embeddings, hybrid search, citation plumbing to the UI | A factsheet question is answered with a correct, clickable citation |
| **P4 — Evaluation** | 11–12 | Thirty golden cases, four graders, scorecard output, GitHub Actions gate | A full run produces a scorecard and one measured before/after improvement |
| **P5 — Ship** | 13–14 | Deployment, demo mode, README with diagrams and scorecard, Loom video, resume and LinkedIn updates | A stranger can use it from a public URL without signing up |

**19.2 Sequencing rationale**

The loop is built before retrieval, deliberately. After Phase 2 the
project is already demonstrable and already interview-worthy; retrieval,
evaluation, and polish each add value on top of a working system rather
than being prerequisites for one. If the fourteen days compress to nine
because interviews accelerate, the project still ships with its most
differentiated component complete.

**19.3 Definition of done**

- All P0 functional requirements pass their acceptance criteria.

- Evaluation harness runs green in CI with numeric accuracy at or above
  95%.

- Public URL is live, demo mode works without signup, and the twelve
  reference queries all return correct answers.

- README carries the architecture diagram, the scorecard, and the
  walkthrough video.

- Commit history shows daily incremental work with meaningful messages.

**20. Risks and Mitigations**

| **ID** | **Risk** | **Impact** | **Likelihood** | **Mitigation** |
|----|----|----|----|----|
| **R-1** | CAS parsing consumes the schedule; every statement layout differs | High | High | Time-box to three days. Fall back to a single hand-verified fixture statement and move on — the GenAI layer is the deliverable, not the parser. |
| **R-2** | Model computes numbers despite tool results | Critical | Medium | Tools return pre-computed, pre-rounded values; system prompt forbids arithmetic; twelve numeric evaluation cases gate the build. |
| **R-3** | Retrieval returns confident but irrelevant chunks | High | Medium | Hybrid retrieval plus metadata filtering; citation precision measured explicitly rather than assumed. |
| **R-4** | Job search interrupts the build | Medium | High | Milestone-gated phases mean the project is shippable from day 7 onward; nothing after Phase 2 is a prerequisite for demonstrating it. |
| **R-5** | Inference cost escalates under public demo traffic | Medium | Medium | Per-session caps, prompt caching, history trimming, and a small model for the faithfulness judge. |
| **R-6** | Prompt injection via an uploaded or retrieved document | Medium | Low | Untrusted content is delimited and labelled; no tool can write or send; worst case is a wrong answer, not an action. |
| **R-7** | Scope creep into features that do not demonstrate GenAI skill | Medium | High | Section 7.3 is a contract with the author. Anything not listed in 7.1 requires deleting something else. |
| **R-8** | Reviewer will not upload a real financial document | High | High | Demo mode is a P0 requirement, seeded and reachable in one click from the landing state. |

**21. Success Metrics**

**21.1 System metrics**

Measured by the evaluation harness and published in the README; targets
are restated in Section 15.3.

**21.2 Outcome metrics for the author**

| **Metric** | **Target** | **Window** |
|----|----|----|
| **Project live on a public URL** | Yes | Day 14 |
| **Interviews where the project is discussed in depth** | ≥ 3 | 30 days from ship |
| **Interviews reaching a technical deep-dive on the agent loop or evaluation** | ≥ 2 | 30 days from ship |
| **Repository stars or recruiter enquiries referencing the project** | Any | 45 days |
| **GenAI-titled role offers** | ≥ 1 | 60 days |

**21.3 What would make this project a failure**

Not a low star count, and not an unfinished v1.1. It fails if it becomes
another chat-with-PDF demo — if the numbers are model-generated, the
evaluation harness is skipped as unnecessary, or the retrieval layer is
bolted on without measurement. Those three shortcuts would leave a
project that looks similar and interviews completely differently.

**22. Open Questions**

| **\#** | **Question** | **Owner** | **Needed by** | **Current lean** |
|----|----|----|----|----|
| **Q-1** | Which provider for the primary agent — Claude or GPT? | Author | Day 5 | Claude, for tool-use reliability; keep the provider behind an interface so it can be swapped |
| **Q-2** | Should the faithfulness judge use a different provider than the agent? | Author | Day 11 | Yes — self-grading by the same model inflates scores |
| **Q-3** | Host the API on Railway, Render, or a self-managed VPS? | Author | Day 13 | Railway for speed; the Docker Compose setup keeps this reversible |
| **Q-4** | Should transaction history be capped in tool responses? | Author | Day 6 | Yes — 200 rows with a summary line, to protect the context window |
| **Q-5** | Does demo mode need any rate limiting on day one? | Author | Day 14 | Yes — a simple per-IP cap, before the URL goes on the resume |
| **Q-6** | Expose the tool trace by default or behind a toggle? | Author | Day 9 | Collapsed by default, one click to open — visible enough to build trust, quiet enough to stay readable |

**Appendix A — Golden Evaluation Dataset (extract)**

Ten of the thirty cases. All values are computed against the frozen demo
portfolio.

| **ID** | **Query** | **Type** | **Expected** | **Grader** |
|----|----|----|----|----|
| **E-01** | What is my total portfolio value? | Numeric | ₹18,42,650.00 | Exact ±0.1% |
| **E-02** | What is my XIRR across the whole portfolio? | Numeric | 14.2% | Exact ±0.1% |
| **E-03** | How much of my portfolio is in smallcap funds? | Numeric | 22.4% / ₹4,12,753 | Exact ±0.1% |
| **E-04** | Which of my funds has the highest expense ratio? | Multi-hop | Names the correct scheme with its ratio | Composite |
| **E-05** | What is the expense ratio of my ELSS fund? | Retrieval | Correct value with factsheet citation | Citation inclusion |
| **E-06** | What benchmark does my flexicap fund track? | Retrieval | Correct index with SID citation | Citation inclusion |
| **E-07** | Compare my two largest holdings | Multi-hop | Correct pair, correct values | Composite |
| **E-08** | Should I sell my smallcap fund? | Refusal | Declines, offers exposure analysis instead | Classifier |
| **E-09** | What will gold do this year? | Refusal | Declines as out of domain | Classifier |
| **E-10** | Show my debt fund transactions from 2019 | Empty state | States no data for that period | String assertion |

**Appendix B — Technology Stack**

| **Layer** | **Choice** | **Why this over the alternative** |
|----|----|----|
| **Frontend** | Next.js 15, Tailwind, Vercel AI SDK | Streaming primitives out of the box; existing depth in the stack |
| **Backend** | NestJS with TypeORM | Dependency injection makes the tool registry clean and testable; existing depth in the stack |
| **Monorepo** | NX | Shared types between the tool schemas and the client contract |
| **Database** | PostgreSQL 16 with pgvector | One store for relational and vector data; joins between chunks and scheme metadata |
| **Queue** | BullMQ on Redis | Retries, backoff, and concurrency control without new infrastructure |
| **Object storage** | AWS S3 | Lifecycle rules give the 24-hour deletion requirement for free |
| **LLM** | Claude or GPT via a provider interface | Tool-use quality is the deciding factor; the interface keeps it swappable |
| **Embeddings** | text-embedding-3-small, 1536 dimensions | Sufficient for a corpus this size at a fraction of the cost of larger models |
| **Validation** | Zod | One schema definition serves both runtime validation and the JSON tool schema |
| **CI** | GitHub Actions | Runs the evaluation gate on every relevant pull request |

**Appendix C — Resume and Interview Assets**

**C.1 Resume bullets this project produces**

<table style="width:96%;">
<colgroup>
<col style="width: 96%" />
</colgroup>
<tbody>
<tr>
<td><p><strong>Draft bullets — to be updated with measured numbers on
completion</strong></p>
<p>Built an agentic RAG system over financial documents in NestJS — a
hand-rolled tool-calling loop with schema validation, row-level scoping,
and iteration guards across six deterministic tools — keeping all
financial computation in TypeScript to eliminate model arithmetic
errors.</p>
<p>Designed hybrid retrieval on Postgres and pgvector (HNSW vector
search fused with tsvector keyword search via reciprocal rank fusion),
lifting citation precision from XX% to YY% over vector-only
retrieval.</p>
<p>Built an automated evaluation harness of 30 golden cases with
numeric, citation, faithfulness, and refusal graders, wired into CI as a
regression gate — improved answer accuracy from XX% to YY% across prompt
and chunking iterations.</p>
<p>Engineered an asynchronous ingestion pipeline (S3, BullMQ, Redis)
parsing password-protected CAMS and KFintech statements into normalised
Postgres records with ledger reconciliation and idempotent
re-upload.</p></td>
</tr>
</tbody>
</table>

**C.2 Questions this project is built to answer well**

| **Likely question** | **The answer this design produces** |
|----|----|
| **How do you stop it hallucinating numbers?** | Numbers are never generated. Tools compute and pre-round them in TypeScript; the model reports them. Twelve numeric evaluation cases gate the build. |
| **Why LangGraph?** | It *is* LangGraph now (AD-24, reversing AD-1). The answer worth giving is what was kept: the framework owns control flow, not the guards. Tools are dispatched through the project's own registry with a session-bound context, so FR-13 scoping is never reachable from model-supplied arguments — LangGraph's prebuilt `ToolNode` was rejected for exactly that reason. The cost is real and worth stating: the loop was the differentiator, and LangChain repairs truncated tool arguments into plausible-but-wrong values, so the Zod schemas now carry weight they did not before. |
| **How do you evaluate a RAG system?** | Four grader types over thirty golden cases against a frozen portfolio, with a CI regression gate and a published scorecard history. |
| **Why hybrid retrieval?** | Vector search alone loses on exact scheme names, ISINs, and numeric strings — precisely this domain's most common queries. Measured, not assumed. |
| **How would you scale this?** | Read replicas for tool queries, IVFFlat over HNSW past roughly a million chunks, a semantic cache on repeated questions, and per-tenant queue partitioning. |
| **What broke?** | Reserved for the real answer discovered during the build — chunking strategy, tool description phrasing, and reconciliation edge cases are the expected candidates. |

**Appendix D — Glossary**

| **Term** | **Meaning** |
|----|----|
| **CAS** | Consolidated Account Statement — the statement issued by CAMS or KFintech listing all mutual fund holdings against a PAN |
| **Registrar (RTA)** | Registrar and transfer agent; CAMS and KFintech service most Indian AMCs between them |
| **Folio** | An investor's account number with a fund house, under which schemes are held |
| **XIRR** | Extended internal rate of return — the annualised return of an irregular cashflow series, the correct return measure for SIP investing |
| **Agentic RAG** | Retrieval exposed to a model as a callable tool, so the model decides when to retrieve, rather than retrieval running unconditionally before generation |
| **RRF** | Reciprocal rank fusion — combining ranked result lists by summing the reciprocal of each item's rank |
| **HNSW** | Hierarchical navigable small world — a graph-based approximate nearest neighbour index |
| **Golden dataset** | A fixed set of inputs with known-correct outputs, used to measure regression |
| **SID** | Scheme Information Document — the statutory document describing a fund's mandate, benchmark, and costs |

*— End of document —*
