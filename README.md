# Agentic Credit Risk Workbench — Backend

Multi-tenant pre-loan eligibility and credit-risk assessment for financial institutions. The primary business scope is the revised pre-loan underwriting brief. The earlier post-loan monitoring implementation is preserved as an explicit legacy demo, not the new underwriting workflow.

## Implemented foundation

- Provider-neutral JWT signed identity verification (EdDSA, issuer, expiry and optional audience); organization roles come from database membership, never client/model claims.
- Organization registration and membership-aware application list/create/detail APIs.
- PostgreSQL row-level security, transaction-local tenant/user settings and rejection of superuser/BYPASSRLS runtime connections.
- Idempotent application creation, exact integer-paise amounts, audit events and cross-tenant denial.
- pgvector policy chunk schema with immutable evidence, BGE-M3 (1024 dimensions) embedding validation and approved tenant/product/version/date/revision-filtered semantic search.
- Four underwriting role contracts: cash flow, credit history, debt/repayment capacity and policy compliance. Execution is explicitly not configured yet; the old two-agent workflow is available only in legacy demo mode.
- Scores and eligibility recommendations remain unconfigured, rather than inventing a methodology or applying the old overdue rule to new loans.

## Local development

Use PostgreSQL with the pgvector extension and separate migration-owner/runtime logins. Credentials stay in ignored `.env`.

```sh
npm ci
npm run db:migrate
npm run dev
```

Set `APPLICATION_MODE=underwriting` (default). Configure `AUTH_BASE_URL`, the verified branch token `AUTH_ISSUER`, and `AUTH_JWKS_URL` to enable authenticated application calls. Set `AUTH_AUDIENCE` when the provider issues an audience. The current frontend has no login integration. Server-side signature and membership checks remain enforced; no identity provider is provisioned. Development uses local PostgreSQL.

Embedding calls use a local Hugging Face TEI service at `EMBEDDING_URL`; pin `BAAI/bge-m3` to the same exact model commit on that service and in `EMBEDDING_REVISION`. Model identity, revision, finite dimensions and vector normalization are verified. Queries fail rather than falling back to keyword search. The small initial corpus uses exact filtered cosine ranking; an approximate index should be added only after corpus/recall tests justify it. No retrieval percentage is claimed.

Authenticated endpoints live under `/api/workbench`:

- `GET/POST /organizations`
- `GET/POST /organizations/:organizationId/applications`
- `GET /organizations/:organizationId/applications/:applicationId`
- `POST /organizations/:organizationId/policies/search`

Application POSTs require a UUID `Idempotency-Key`. Lists return at most 50 applications and an optional `nextCursor`.

## Verification and remaining implementation

`npm run check` and `npm run format:check` cover types, lint, tests and production build. Opt-in `UNDERWRITING_TEST_DATABASE_URL` must name a dedicated local `/underwriting_test_...` database with a non-bypass role. Adding `UNDERWRITING_TEST_OWNER_DATABASE_URL` enables real pgvector filtering fixtures; these are clearly synthetic embeddings, not live model acceptance. Historical integration suites use explicit `APPLICATION_MODE=legacy_demo` and remain separate.

This is the tenant/application/retrieval foundation, not the complete expanded platform. Policy approval APIs, broad document extraction, BullMQ/Redis jobs, four Python/LangGraph agents and tenant-scoped MCP, query rewriting/reranking and relevance-driven retrieval, approved scoring/report generation and final lending-decision workflow still need implementation and live acceptance. See the primary brief; do not mark these complete from schemas or role cards alone.

## Direct document uploads

Reusable presigned PUT/GET storage, tenant-prefixed key builders and verified completion are implemented for policy PDFs. File bytes travel directly from the browser to private S3. Existing borrower originals remain readable; new borrower uploads are deferred. No OCR, workers or RAG are introduced by this feature. The real S3 adapter has passed a synthetic presigned upload/download check; authenticated application upload acceptance remains pending.

### S3 credentials and browser uploads

Put actual values in ignored `backend/.env`, never `.env.example`:

```dotenv
AWS_REGION=us-east-1
S3_DOCUMENT_BUCKET=your-private-bucket
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_SESSION_TOKEN=
TEXTRACT_ENABLED=false
```

The S3 access key and secret must be set together. A session token is optional for temporary credentials. These credentials are passed only to the S3 client; Textract and Bedrock do not use them. If all three are blank, S3 uses the SDK's standard profile/role credential chain. The bucket must already exist in the configured region. `S3_BUCKET` remains a fallback when `S3_DOCUMENT_BUCKET` is empty.

`config/s3-upload-policy.example.json` is an S3-only IAM template for the existing private document prefix. Replace the bucket placeholder before attaching it to the upload IAM user. It grants object reads/writes, not Textract, Bedrock, public access or bucket administration. Customer-managed KMS encryption may require separate key permissions. Do not put access keys in frontend settings.

Browser PUTs also require bucket CORS. `config/s3-cors.example.json` contains the local Vite origins and required checksum/metadata headers. Merge it with any existing bucket rules; replace the origins with the exact frontend URL for deployment. Keep S3 Block Public Access enabled. The example files are not applied automatically and do not prove a successful upload.

Real S3 verification passed against the configured N. Virginia bucket using a 414-byte synthetic PDF: signed PUT/GET returned 200, checksum/metadata matched, the HTTP CORS preflight passed, overwrite and anonymous reads were blocked, and probe cleanup returned 204. Bucket Block Public Access was confirmed enabled. This verifies the storage adapter and S3 HTTP path, not a full authenticated application/browser flow. Configuring storage does not enable Textract; keep the worker stopped during S3-only setup. Full API uploads still require the backend's existing access checks and database configuration.

## Background worker

The reusable BullMQ worker runs separately from the API using the same backend package. Use local Redis via `REDIS_URL=redis://127.0.0.1:6379/0`; the defaults `JOB_QUEUE_PREFIX=credit_risk` and `POLICY_QUEUE_NAME=policy-processing` isolates queue keys. Apply the generated TypeORM baseline and security migrations with the migration owner. Start with `npm run worker:dev`, or build and use `npm run worker:start`. Worker health is served on `WORKER_HEALTH_PORT` (default 3002).

Verified policy upload completion automatically enqueues `PROCESS_POLICY_DOCUMENT`. The worker verifies trusted original-object metadata and processes the existing S3 policy PDF asynchronously with AWS Textract. Raw and normalized artifacts are retained separately; extraction quality determines `PARSED`, `REVIEW_REQUIRED` or `FAILED`, without approving a policy. Jobs carry identifiers only and use deterministic IDs with bounded retries. If Redis enqueue is missed after the database commit, retry completion; an automatic outbox recovery mechanism is not implemented yet. The S3 storage path has been verified separately; real Textract and worker processing acceptance remains pending.

## TypeORM database access

The API and worker share a TypeORM DataSource with mapped underwriting entities. Organization/membership, application, document, policy-version, audit and processing CRUD use repositories obtained from the transaction's EntityManager. Tenant settings and row-security checks are applied on the same QueryRunner connection; do not use global repositories for tenant operations. Schema synchronization, schema dropping and automatic startup migrations are disabled.

`npm run db:migrate` now uses TypeORM migrations with the separate migration-owner connection. The runner uses only the three generated TypeORM migrations for the current underwriting schema and security rules. The legacy SQL migration runner and demo seed/reset/policy scripts have been removed. SQL remains explicit for RLS settings, advisory locks, vector ranking and preserved legacy monitoring queries, all executed through TypeORM connections. The `pg` dependency remains the PostgreSQL driver used by TypeORM, not a separate application-managed pool.

### Local TypeORM migration baseline

The local development database was reset with user approval. Underwriting schema changes now use entity-generated TypeORM migrations in `src/migrations/generated/`. Generate changes with `npm run db:migration:generate -- src/migrations/generated/FeatureName`, review the diff, then apply with `npm run db:migrate`. Automatic schema synchronization remains disabled. Tenant security, immutable triggers and custom indexes are retained in a separate scripted security migration. Provision the existing `credit_risk_app` runtime role before applying that migration.

Only the generated TypeORM migrations remain active; legacy SQL migration and demo setup files have been removed. This fresh baseline targets new/reset databases; existing hosted databases require a reviewed transition before using it.

Legacy monitoring routes are historical application code; the new migration baseline does not create or seed their tables. Current development uses underwriting mode.

The retired local PaddleOCR runtime and top-level statement demo fixtures have been removed. Current policy extraction uses AWS Textract; `tests/fixtures` remains for unrelated existing test inputs.

## Structure-aware policy chunking (Phase 4)

A successfully parsed extraction now queues a separate `CHUNK_POLICY_DOCUMENT` job. The worker loads the immutable normalized S3 artifact, builds logical units from headings/text/lists/tables, enforces token limits, validates source coverage and persists a complete chunk run in one transaction. A retry resumes the chunk stage; it does not call Textract again. Extractions requiring review are not automatically chunked.

Defaults: `CHUNK_TARGET_TOKENS=500`, `CHUNK_MAX_TOKENS=800`, `CHUNK_OVERLAP_TOKENS=75`. Limits, tokenizer identity and algorithm version determine the chunking profile. `@langchain/textsplitters` provides a deterministic `RecursiveCharacterTextSplitter` fallback for oversized text only. `js-tiktoken` / `cl100k_base` measures offline budgeting tokens; these are not claimed to be exact counts for a future Cohere or Bedrock model. No model calls or embeddings are made by this stage.

Chunk runs and chunks use new `policy_chunk_runs` / `policy_document_chunks` tables with tenant RLS, composite source relationships, deterministic IDs and immutable completed results. Policy/document/version ownership is held by the run and inherited by its chunks through a tenant-scoped foreign key. The earlier vector-backed `policy_chunks` table is historical and is not read or populated by this stage.

After running the generated migrations, inspect persisted results through authenticated `GET /api/workbench/organizations/:organizationId/documents/:documentId/chunks?runId=...&after=...`. The optional cursor is the last chunk index. Owner/admin membership can request or retry the current chunk profile with `POST` to the same path and an empty JSON body. Failed chunk jobs retry independently; an already completed profile is idempotent. The server chooses the source extraction and profile; clients do not submit policy text, S3 keys or tenant authorization claims.

For a local preview of a normalized extraction you have downloaded through the authorized extraction workflow:

```sh
npm run chunks:inspect -- --file /absolute/path/to/normalized-policy.json
```

The command is disabled in production and writes chunk text intentionally to its terminal output. Background logs contain IDs and metrics, not policy text. No frontend UI is added.

Limitations: missing/misclassified Textract headings cannot be reliably reconstructed; ambiguous hierarchy stays flat. Where explicit column-header flags are absent, the first table row is repeated as source context rather than asserted to be a header. Oversized indivisible rows/critical expressions fail validation instead of being truncated. Real-policy manual inspection, live AWS acceptance and full database/Redis retry acceptance remain pending while testing is paused. Do not begin embeddings until chunk quality is accepted.

## Accepted-chunk embeddings (Phase 5)

An owner/admin can record chunk-quality acceptance with `POST /api/workbench/organizations/:organizationId/documents/:documentId/chunks/accept` and `{chunkRunId, reason}`. This is a source-quality action, not a lending decision or executable-policy approval. Request an index run with `POST .../:documentId/embeddings` and `{chunkRunId}`; inspect runs with `GET .../:documentId/embeddings`. The worker rechecks the current accepted chunk source, stores only missing vectors and never reruns extraction/chunking for an embedding retry.

The adapter is disabled by default. Configure `POLICY_EMBEDDING_ENABLED`, `POLICY_EMBEDDING_PROVIDER=cohere`, an explicitly approved `POLICY_EMBEDDING_MODEL` / `POLICY_EMBEDDING_VERSION`, `POLICY_EMBEDDING_DIMENSIONS`, and `COHERE_API_KEY` in backend `.env`. Model selection/quality acceptance remains pending; no model is silently enabled. The Cohere v2 adapter uses native fetch, float output, explicit search-document/query input type, no truncation, response validation and L2 normalization. Its fixed endpoint prevents clients from substituting arbitrary embedding URLs.

Profiles retain provider/model/version/dimensions and normalization-method identity. Variable-dimension vectors have a database dimension check and composite source/run/tenant foreign keys; later retrieval must filter the same profile and dimensions. Only fully embedded runs may be retrieved. No ANN index over mixed dimensions or new retrieval endpoint is introduced here. Immutable vectors and completed runs preserve older profiles for audit.

Paid calls use bounded batches (default 8), a configured chunk cap (default 2000), per-call timeout, delayed continuation and the existing BullMQ backoff. Persisted batches are skipped after retries. A response received just before a database crash can repeat one provider batch; remote exactly-once billing is not assumed. Provider errors are sanitized, and policy text is not included in worker logs. No live provider calls or Phase 5 tests have been performed.

### Policy vector retrieval

`POST /organizations/:organizationId/policies/retrieve` accepts `query`, `productCode`, optional `policyVersionId`, optional `assessmentDate` and optional `topK` (default 5, maximum 20). Membership is checked before embedding calls. Results require an approved, effective policy version, the current accepted chunk run and a completed index matching the configured embedding profile. Each passage includes its source chunk, document, policy version, section, clause and page range. Exact cosine search is bounded to 20,000 eligible vectors; no mixed-dimension ANN index or unmeasured hybrid/reranking path is enabled. Audit events contain IDs and counts, not the query or document contents.

This implementation has static validation only; tenant isolation, citation quality, provider calls and retrieval metrics await runtime acceptance.

### Grounded policy answers and retrieval evaluation

`POST /organizations/:organizationId/policies/answer` accepts the same product/date retrieval query with an optional exact policy version. Set `POLICY_RAG_ENABLED=true`, `BEDROCK_POLICY_MODEL_ID` and the AWS region only after choosing an approved Converse-compatible model and granting its IAM access. Default AWS credentials stay server-side. No model is selected or enabled automatically. Answers are decision support, with exact quotations checked against retrieved passages. Source metadata is attached by the server; an exact quotation validates citation provenance, not the correctness of every generated interpretation. Human review is required. Requests are bounded to five passages, 40,000 source characters, 2,500 output tokens and a 60-second timeout, with no automatic paid-model retry.

`npm run retrieval:evaluate -- /absolute/path/reviewed-judgments.json` computes macro Recall@1/3/5, MRR, mean/p95 latency and failed question IDs from a manually reviewed result file; it makes no network or model calls. Each judgment must include its tenant, policy version, question, expected clause/page, relevant chunk IDs, ranked retrieved IDs and measured latency. File metadata requires dataset version, embedding profile and reviewer/date. This command has not been executed. No real golden dataset or baseline exists yet; representative uploaded policies must be manually judged before any quality claim, hybrid retrieval or reranking decision.

### Loan application preparation lifecycle

Existing tenant-scoped application creation/list/detail and private borrower-document upload remain the application foundation. Applications now include `revision` and `updatedAt`. `PATCH /organizations/:organizationId/applications/:applicationId/status` accepts `status`, `expectedRevision` and a reason (10–1,000 characters). Owner/admin/analyst transitions are draft → awaiting_evidence, awaiting_evidence → draft/ready_for_review, and ready_for_review → awaiting_evidence. A stale revision fails with 409. Entering review requires a stored borrower document; this does not assert verified extraction or complete evidence. No analyst endpoint can approve/reject a loan. Database grants restrict writable columns and a trigger protects application metadata and revisioned transitions. Every transition records an audit event. Runtime acceptance remains pending.

### Borrower statement processing

`POST /organizations/:organizationId/documents/:documentId/borrower-extraction` queues an explicitly requested PDF bank-statement extraction; other document categories/formats are rejected by this version. `GET` at the same path returns processing metadata and a short-lived private normalized-artifact download. The existing S3 upload flow is reused. Jobs carry only tenant/run IDs; workers load the stored document and application linkage from PostgreSQL.

Textract start tokens, job IDs, pagination checkpoints, raw artifact hashes and normalized results are persisted. Polling releases the worker slot; retries reuse captured upstream work. Artifacts preserve tables, layout, text confidence, geometry and page/block references. Every result requires review: this version does not guess transaction columns, amounts, dates, income or balances and does not mark extracted figures verified. Bank-statement field mapping and analyst financial-value verification remain prerequisites for authoritative metrics. Other document types will need their own normalized contracts. Raw/provider state is not returned by the inspection API. Paid calls and runtime acceptance have not been exercised.

### Verified monthly financial metrics

`POST /organizations/:organizationId/applications/:applicationId/metrics` is restricted to owner/admin/reviewer. The body includes a `period` (`YYYY-MM`), a verification reason and up to five distinct classified inputs: `gross_income`, `debt_service`, `operating_income`, `cash_inflow`, `cash_outflow`. Each input includes integer `amountPaise`, document/extraction IDs, page, element ID and its exact standalone amount/table-cell quotation. Source artifacts must belong to the same application, match the stored hash, and have completed statement extraction. The quoted rupee value must equal the supplied paise amount. Human reviewers attest classification, monthly period, completeness and suitability; source matching alone cannot establish those semantics. This is an explicit manual mapping step, not automatic transaction interpretation.

The versioned `monthly-metrics-v1` catalog calculates DTI = monthly debt service / monthly gross income, DSCR = monthly operating income / monthly debt service, and net cash flow = monthly inflow − monthly outflow. Ratios use bigint arithmetic rounded to six decimals (half away from zero); money remains exact integer paise. Missing inputs and nonpositive denominators produce explicit unknown states. No eligibility threshold, score or lending decision is inferred. Each immutable run preserves all inputs, source references, formula version, reviewer and application revision. GET lists the latest 20 runs. Runtime and arithmetic acceptance remain pending; no tests were run.

### Read-only assessment tools

The internal assessment-tool factory binds verified server identity, organization, application, exact policy version, assessment date and agent role. Models receive only narrow arguments: an optional evidence-page cursor, a policy query or a previously retrieved chunk ID. Application summary, current-revision verified metric snapshots, borrower-document presence and cited policy retrieval reuse the existing domain services. No tool writes evidence, metrics, rules, application status or a lending decision. Each session allows at most 16 calls, with metadata-only requested/succeeded/failed audit records. Missing evidence is explicit; document presence does not prove verified credit history or financial facts. Runtime isolation and tool acceptance remain pending.

### Four-agent assessment workflow

`POST /organizations/:organizationId/applications/:applicationId/assessments` accepts a policy version, assessment date and UUID `Idempotency-Key`. Enable `UNDERWRITING_ASSESSMENT_ENABLED` and explicitly configure a Converse/tool-use-compatible `BEDROCK_ASSESSMENT_MODEL_ID` only after model approval. The shared BullMQ worker runs four parallel LangGraph nodes: cash flow, credit history, debt capacity and policy compliance. Each node has the read-only tool permissions described above. No model is enabled automatically and no lending decision is made.

Assessments pin the application revision, exact approved/effective product policy, optional immutable metric run and model. Per-agent state/results persist after each node. Model calls are bounded to eight turns, 16 tools, 2,500 output tokens per turn and a 180-second provider deadline; tool context has a separate size cap. Structured findings require observed evidence IDs; policy observations require exact quotes from retrieved chunks, with server-saved policy provenance. Quotes establish provenance, not semantic correctness. Missing bureau/financial evidence remains a gap.

GET the collection/detail paths for progress. `POST .../assessments/:assessmentId/retry` with a failed agent and a new UUID `Idempotency-Key` creates a linked run, copying other outcomes and rerunning only that agent when application/policy context is unchanged. Settled runs and successful outcomes are protected from mutation. Membership is rechecked through bound domain tools, and application changes invalidate affected findings. A process failure can repeat an unfinished paid agent; successful saved nodes are reused. Runtime execution, live model behavior and end-to-end acceptance remain unverified.

### Approved policy rules and explainable scoring

Policy version transition: `POST /organizations/:organizationId/policy-versions/:policyVersionId/transition` with action `approve` (effective dates and reason) or `retire` (reason). Approval requires accepted source chunks and an owner/admin/reviewer different from the uploader. Approved source metadata is immutable.

Rule sets live under the same policy-version path at `/rule-sets` (GET/POST). Creation requires UUID `Idempotency-Key`, a unique version and explicitly selected `sum_passed_points` methodology. Rules name a supported metric, operator (`lt/lte/gt/gte/eq`), ratio/paise threshold, integer points, mandatory flag and exact accepted source chunk/quote. Thresholds are tenant-supplied, never invented. Rule set transition (`POST /rule-sets/:ruleSetId/transition`) is candidate → independently reviewed → active. Activation requires owner/admin; an existing active set is retired. Definitions and approval history remain immutable.

`POST .../applications/:applicationId/assessments/:assessmentId/rule-evaluations` evaluates the optional specified active rule set (or the active set for that exact policy version) against the assessment's pinned verified metric snapshot. GET lists saved evaluations. Ratio comparisons use exact numerator/denominator cross-multiplication rather than rounded display values. Every outcome includes its input, threshold, source and point contribution; missing inputs keep the score unknown. Without an approved effective policy/active methodology the result is Not configured. Scores and criteria signals are decision support, never a final lending decision. Runtime approval/scoring acceptance remains pending.

### Human review and audit

`GET .../applications/:applicationId/assessments/:assessmentId/review` returns persisted findings, policy sources, exact metric inputs/formulas, scoring explanations and explicit uncertainty warnings. `GET .../review/events?beforeRevision=...` paginates immutable review history. `POST .../review/actions` takes an action (`note`, `submit`, `request_evidence`, `approve`, `reject`), reason, expected review revision, optional limitations acknowledgement and UUID Idempotency-Key. Review states are open, submitted, needs_evidence, approved and rejected. Evidence requests require a new assessment before a new review.

Final actions require a current submitted assessment and approved source policy; recorded limitations must be acknowledged. Final human outcomes are separate from AI findings and from application preparation status. Notes may be appended after a decision; the decision cannot be overwritten. Every action records its actor, timestamp, source metric/evaluation IDs, warning snapshot and audit event. Existing access infrastructure is unchanged: requested authentication/tenancy removal was blocked by automatic review and is not included. No runtime acceptance has been performed.

### Reviewed assessment reports

After a final human outcome, POST an empty JSON body to `.../assessments/:assessmentId/reports` with UUID Idempotency-Key. Reports snapshot the exact human-review event and its pinned metric/evaluation/rule versions, findings, source references and recorded warnings. They do not call an LLM or silently replace facts with a newer scoring run. Stale application revisions cannot produce a new final report.

The artifact is escaped, printable HTML (not PDF), with no scripts or remote assets. It is stored privately using the shared S3 adapter under a versioned immutable key. GET the reports collection for status/version/hash; GET `.../reports/:reportId/download` returns a short-lived attachment URL. A repeated request key resumes the same saved snapshot after a failed upload. A new key creates a new numbered version; ready artifacts and snapshots cannot be overwritten. The renderer format is versioned, and SHA-256 checks prevent changed rendering logic from overwriting an old report. No live S3 or rendering acceptance has been executed.

### Backend operations and deployment runbook

- Run API (`npm start`) and worker (`npm run worker:start`) as separate processes from the same built revision. Use Node 24, PostgreSQL with pgvector, durable Redis and a private S3 bucket. API and worker share the runtime database role and queue prefix. Keep the migration owner separate from runtime settings. No cloud resources have been provisioned by this change.
- Use `/health/live` for process liveness, `/health/dependencies` for API database/Redis readiness, and the worker's `/health/ready` for worker readiness. The dependency endpoint returns 503 when either dependency is unavailable. Legacy `/health/ready` retains its earlier behaviour; it is not the deployment dependency gate. Readiness does not prove AWS/model credentials or live acceptance.
- Inspect recent queue failures at `/api/workbench/organizations/:organizationId/operations/jobs?state=failed` using the existing access layer. Other supported states are active/waiting/delayed. Results are filtered by the existing workspace context from a bounded 100-job sample, not an exhaustive queue-wide report. Unknown failure messages are replaced with a generic code; payloads, credentials and signed URLs are omitted. A completed queue job may still have partial agent failure: inspect the persisted assessment and use its targeted retry endpoint.
- Retry through domain endpoints with the same request key when resuming an interrupted operation. Do not delete completed queue IDs or reset processing records to force paid upstream work. Saved Textract pages, embedding batches and successful agent outcomes are reused. Remote exactly-once billing is not guaranteed after a crash between provider response and persistence.
- Request IDs are generated server-side, returned in X-Request-Id, propagated through async logs and attached to audit metadata. Logs contain route templates, job IDs, outcomes/durations, retrieval latency and Bedrock-reported token counts; provider text/prompts and common secret fields are redacted. Ship JSON logs to the chosen logging backend and alert on failures, queue age, Redis memory, repeated provider throttling and unexpected token/page volumes. Logs are operational telemetry, not a complete billing ledger.
- AI start/retry/answer and embedding/borrower-extraction routes have a conservative per-process request limit in addition to the API limiter. It does not replace a shared edge limit or an account budget across multiple instances. Existing page/chunk/batch/context/output/attempt limits remain enforced; keep models disabled until approved.
- Termination stops new work and drains active jobs: API shutdown allows 90 seconds and worker shutdown 300 seconds before forced termination. Configure the host termination grace accordingly. Do not scale API instances as a substitute for worker concurrency planning.
- Use `config/aws-runtime-policy.example.json` as an undeployed, placeholder IAM template. Substitute the private bucket/region and exact approved model ARN; add only the exact inference-profile/cross-region model ARNs or KMS key permissions required by the deployment. Textract async actions have no resource-level scope and are region-restricted in this example. Keep S3 Block Public Access enabled and use IAM roles, not browser credentials. No IAM policy, bucket setting, KMS setting or AWS budget alert has been applied.
- Store secrets in the deployment's secret manager; keep .env local/ignored and never expose backend keys to Vite. Run migrations as a separate release step using the owner: `npm run db:migrate` in an install with development tooling, or `node node_modules/typeorm/cli.js migration:run -d dist/connection/migration-data-source.js` from the compiled release. Never enable synchronize or run destructive schema resets in deployment.
- Enable PostgreSQL point-in-time recovery, S3 versioning and durable Redis persistence under the bank's retention policy. Restore database and artifact references together; verify hashes and review source versions before resuming workers. Perform an isolated restore rehearsal before relying on the backup policy. No backup/restore configuration or rehearsal was performed here.
- CI retains the existing application checks and adds a production dependency audit gate. The cross-spawn production advisory was addressed with an in-range lockfile update. Development-only advisories may still remain; review dependency changes rather than using force upgrades. Do not promote dev to main or deploy until runtime acceptance and the unresolved single-workspace/no-auth design are settled.

Production readiness is not accepted yet: cloud permissions/budgets, retained access-design changes, provider keys, live policy-to-reviewed-report execution, representative extraction/retrieval quality and recovery verification remain pending. Tests, frontend work and integration execution were deferred by request.

## Separate Textract credentials

Set `TEXTRACT_ACCESS_KEY_ID`, `TEXTRACT_SECRET_ACCESS_KEY` and optional `TEXTRACT_SESSION_TOKEN` in ignored `.env`. These apply only to Textract; S3 retains its own credential pair. Empty dedicated settings use the standard AWS profile/role chain; partial pairs fail startup validation. Enable extraction explicitly with `TEXTRACT_ENABLED=true`.

The Textract IAM user needs StartDocumentAnalysis/GetDocumentAnalysis in the bucket region and GetObject on the private source prefix; see `config/textract-policy.example.json`. The initial source-object read returned AccessDenied403; the user has since updated IAM permissions. Those updated permissions have not been exercised. Extraction acceptance remains pending a real document. No further live checks are planned.

## Titan policy embeddings

For Amazon Bedrock, select `POLICY_EMBEDDING_PROVIDER=bedrock`, `POLICY_EMBEDDING_MODEL=amazon.titan-embed-text-v2:0`, `POLICY_EMBEDDING_VERSION=amazon.titan-embed-text-v2:0` and `POLICY_EMBEDDING_DIMENSIONS=1024`. Enable explicitly with `POLICY_EMBEDDING_ENABLED=true`. Put `BEDROCK_ACCESS_KEY_ID`, `BEDROCK_SECRET_ACCESS_KEY` and optional `BEDROCK_SESSION_TOKEN` only in ignored `.env`; these are passed to the embedding client independently of S3/Textract. Blank credentials retain IAM role/profile support.

Document chunks and retrieval queries use the same Titan model and L2-normalized vectors. Titan accepts one text per invocation; batches execute sequentially with a shared 45-second deadline and no automatic SDK retry. Existing vector validation and immutable profile filtering remain. Prior Cohere vectors must be re-embedded under the Titan profile before Titan queries can retrieve those documents. No embedding calls or document processing have been run for this change.

Grant the Bedrock IAM user `bedrock:InvokeModel` on `arn:aws:bedrock:us-east-1::foundation-model/amazon.titan-embed-text-v2:0`. This does not grant access to generation models.

## Nova language model

Policy answers and the four assessment agents use `amazon.nova-micro-v1:0` when configured through `BEDROCK_POLICY_MODEL_ID` and `BEDROCK_ASSESSMENT_MODEL_ID`. Both clients use the dedicated Bedrock credential settings, separate from S3 and Textract. Explicit enable flags remain off in the example. Nova tool schemas omit unsupported top-level `additionalProperties`; server tool argument validation and permissions remain unchanged.

Grant `bedrock:InvokeModel` on `arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-micro-v1:0` in addition to the Titan embedding resource. No inference calls or tests have been run for this configuration; account model access remains unverified.

## Single-workspace access

Underwriting APIs do not require a login or bearer token. GET `/api/workbench/workspace` resolves or creates one server-managed workspace. All requests use the same explicitly unverified operator label; client headers cannot select an identity. Existing operator and workspace names are retained to preserve stored records.

Organization selection/registration routes are unavailable. Organization paths are restricted to the resolved workspace. Validation, database role checks, row security, rate limits, cost limits and review constraints remain. This is public access, not authenticated authorization: anyone who can reach the API can access the shared workspace and its enabled actions, including paid provider operations. CORS only controls browser response access. Use synthetic data until authentication is added.

No `LOCAL_WORKSPACE_ENABLED` flag is needed to access the API. The existing development-only flag remains restricted to loopback development and controls optional local policy indexing. Database configuration and applied migrations are still required for workspace and application records. Without them, business requests return `503 DATABASE_UNAVAILABLE`; `/health` only reports process liveness.

### Local policy indexing

In local workspace mode, structurally validated completed chunks are accepted for technical indexing and queued for embeddings automatically. The audit reason explicitly distinguishes technical acceptance from policy approval. Extraction review failures and chunk validation failures still stop this path. The normal non-local acceptance workflow is unchanged.

Embedding preparation/queue IDs are idempotent, so a failed enqueue can be retried through the chunk job without rerunning Textract. This does not approve or activate a policy; approved-source retrieval and independent-review restrictions remain. No documents, workers or model calls have been exercised.

## Basic ARM64 API image and inline EC2 deployment

This phase packages only the API. The existing server starts without database, Redis or provider settings; `GET /health` returns HTTP 200 with `{"status":"ok","service":"credit-risk-api"}`. The Docker context excludes `.env` and local credentials, so local integration settings are not inherited. No worker is started. Configuration validation remains; underwriting access follows the single-workspace policy above. `/health` is process liveness; `/health/dependencies` correctly returns 503 while services are not configured. Business endpoints are not ready for use in this phase.

The multi-stage Dockerfile uses the verified Node.js 24.22.2 Debian slim multi-platform digest, locked production dependencies, compiled JavaScript, a non-root user and a direct Node command for signal handling. It supports `linux/arm64`. Production installs skip lifecycle scripts. The lockfile includes optional msgpackr extraction acceleration with Linux ARM64 prebuilds; msgpackr retains its JavaScript fallback. No non-optional runtime dependency excludes ARM64 in its package metadata. The workflow is configured to verify ARM64 build and startup with an isolated smoke step before publication; an actual hosted run is still pending.

`.github/workflows/deploy.yml` runs on main pushes and manual dispatch. It calls the existing CI workflow for formatting, audit, lint, types, tests and build. CI's standalone push trigger excludes main to avoid duplicate push validation; PR and other branch checks remain. Existing PostgreSQL/Redis CI fixtures are isolated tests, not deployed services. Manual dispatch from other branches skips both CI and deployment; production runs require main. No GitHub environment is introduced, preserving the existing main-branch OIDC trust.

After CI succeeds, a native `ubuntu-24.04-arm` job builds the image and verifies `/health`, ARM64, non-root execution and clean SIGTERM exit with container networking disabled. OIDC/ECR authentication happens afterward. The exact smoke-checked image is tagged with the full commit SHA and pushed without rebuilding, then resolved to its ECR digest. SSM deploys that exact digest to EC2. Production runs are serialized and not cancelled midway.

Required repository variables: `AWS_REGION=us-east-1`, `AWS_ROLE_ARN=arn:aws:iam::143853719652:role/credit-risk-workbench-github-role`, `ECR_REPOSITORY=credit-risk-workbench-backend`. No permanent AWS keys are needed. The role needs ECR authorization plus push/pull permissions on that repository; the existing main-branch OIDC trust must accept both main pushes and manual main runs. Repository action policies must permit the pinned actions. The workflow publishes the SHA tag only; `latest` is not used for deployment. Retain image digests used by active/previous containers. Rerunning a previously published SHA may conflict if SHA tags are immutable; do not delete existing tags as a shortcut.

### Manual EC2 verification

After the workflow publishes successfully, use the EC2 IAM role and dual-stack endpoints. Replace the SHA below with the workflow's full commit SHA; prefer a recorded digest for reproducible subsequent runs. Do not pass the current development `.env` into this basic container.

```sh
AWS_USE_DUALSTACK_ENDPOINT=true aws ecr get-login-password \
  --region us-east-1 --endpoint-url https://ecr.us-east-1.api.aws \
  | docker login --username AWS --password-stdin \
    143853719652.dkr-ecr.us-east-1.on.aws

BACKEND_IMAGE=143853719652.dkr-ecr.us-east-1.on.aws/credit-risk-workbench-backend:FULL_COMMIT_SHA
docker pull "$BACKEND_IMAGE"
docker run --detach --name credit-risk-api --restart unless-stopped \
  --publish 127.0.0.1:3001:3001 \
  --memory 384m --memory-swap 512m --cpus 1 \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m \
  --cap-drop ALL --security-opt no-new-privileges \
  --stop-timeout 100 \
  --log-driver json-file --log-opt max-size=10m --log-opt max-file=3 \
  --env AWS_EC2_METADATA_DISABLED=true \
  "$BACKEND_IMAGE"
curl --fail http://127.0.0.1:3001/health
docker inspect --format '{{.State.Health.Status}}' credit-risk-api
```

This publishes only to the EC2 loopback address. No public port/security group change, IPv6 Docker egress, tunnel or external connection is needed to verify the basic API. ECR authentication/pull uses the host's IPv6 connectivity. Docker stores a short-lived ECR login token, not permanent IAM keys; run `docker logout 143853719652.dkr-ecr.us-east-1.on.aws` after pulling. Do not print that token or commit Docker's credential file.

A 384 MB container limit leaves headroom on the 1 GB host but is an initial bound, not measured production sizing. Images are built on GitHub, not this EC2 instance. Keep the previous working image and its SHA/digest; stop/remove only this named container when replacing it, and do not prune rollback images or volumes. To stop gracefully, use `docker stop --time 100 credit-risk-api`.

Local Docker build (requires an available daemon): `docker build --platform linux/arm64 -t credit-risk-backend:local .`. No RDS, Redis, worker, Bedrock, Textract, Cloudflare, PM2, Nginx or new AWS resource is configured by this phase. Existing integrations remain in the code for later configuration.

Validation for this change: formatting, lint, types, production build, 83 enabled tests and the production dependency audit passed (zero vulnerabilities). Eleven optional service-dependent tests were pending; no production services were configured for them. The compiled production API was started in an isolated folder without `.env` or integration settings: `/health` returned 200, `/health/dependencies` returned 503, protected organization access returned 401, and SIGTERM exited cleanly with code 0. Workflow YAML, shell syntax, permissions and publication gating passed structural validation. Local Docker image building is blocked because no Docker daemon is available at `/var/run/docker.sock`; full ARM64 image smoke checks, OIDC/ECR publishing and manual EC2 execution remain unverified until run in their target environments.

### Inline SSM deployment

Set `EC2_INSTANCE_ID` in addition to the three publishing variables above. The workflow sends inline commands through `AWS-RunShellScript`; it does not require a deploy.sh, repository clone, SSH connection or manually maintained deployment file on EC2. A temporary Docker login directory and an automatic host lock are runtime state, not deployment scripts.

The EC2 command uses only the host IAM instance role, ignoring shared credential files and static key variables. It authenticates using `https://ecr.us-east-1.api.aws` and pulls from `143853719652.dkr-ecr.us-east-1.on.aws` by digest. Pulling and architecture checks complete before touching the running API. No image pruning is performed.

The current `credit-risk-api` container is stopped with a 100-second grace period and renamed to `credit-risk-api-previous`. Its restart policy is disabled while retained so it cannot compete for port 3001 after a host reboot. The replacement has a restart-unless-stopped policy, localhost-only port 3001, 384 MB memory/512 MB total memory-plus-swap, one CPU, a read-only filesystem, limited processes and rotated logs. No environment file, database, queue or model setting is injected. A previous successful deployment container/image is retained; the older backup container is removed on the next replacement, but its image is not pruned.

Health is read from the image's Docker HEALTHCHECK, which requests `/health`; the workflow allows up to 120 seconds for the new container. If replacing or checking the new container fails, an EXIT trap removes the failed candidate, restores the previous container's original name/restart policy and verifies its health. The remote command still returns failure after a successful rollback, so GitHub reports the failed deployment. Initial deployment failure removes its failed candidate when no previous container exists. This is a stop-and-replace deployment with brief downtime, not zero downtime.

The SSM execution timeout is 900 seconds. GitHub polls for up to 20 minutes, tolerating the documented initial InvocationDoesNotExist delay, failing immediately on permission errors or terminal command failure. A host-level lock blocks concurrent remote replacements, including when GitHub loses contact. If polling/host connectivity fails, inspect the printed SSM command ID before retrying; the remote command may still be running. Hard host failure/SIGKILL cannot be guaranteed to execute a shell rollback trap.

AWS prerequisites are not applied by this change: the instance must be an Online SSM managed node with an up-to-date IPv6-capable agent and `UseDualStackEndpoint=true`; its role needs SSM core permissions plus existing ECR pull access. The GitHub role needs `ssm:SendCommand` restricted to `arn:aws:ec2:us-east-1:143853719652:instance/INSTANCE_ID` and `arn:aws:ssm:us-east-1::document/AWS-RunShellScript`, plus `ssm:GetCommandInvocation` (Resource `*`) to poll the result. No IAM PassRole or extra AWS resources are needed for this Run Command. Verify main-branch OIDC trust matches the repository's current name, `nsunny2772/credit-risk-backend`. No GitHub environment is added. Both host SSM and ECR dual-stack outbound HTTPS/DNS connectivity must work; public inbound API/SSH ports are not required.

The previous formatting error and asynchronous queue-test race were fixed in commit `587422e`; both feature CI runs and merged-dev CI passed. This new inline workflow still requires its own validation and an explicitly approved live deployment before any end-to-end AWS success claim.

## Local logs

In development, the API writes JSON logs to `logs/api.log` and the background worker writes to `logs/worker.log`, alongside console output. Files rotate at 10 MB, retaining three files per process type. The directory is created automatically and ignored by Git. Existing redaction applies to both outputs. Restart running development processes to load this change.

Production and test environments use console output only; production Docker log rotation is unchanged. `LOG_LEVEL=silent` disables logging. No additional credentials or packages are required.

## Policy S3 layout

New policy originals use `policies/<policyId>/versions/<versionId>/original.pdf`. Textract artifacts use `policies/<policyId>/versions/<versionId>/extractions/<pipelineVersion>/<raw|normalized>-<sha256>.json`. Policy IDs and version IDs remain immutable and server-generated.

Existing objects under `tenants/<workspaceId>/policies/...` are not moved or renamed. Downloads and processing read the saved object keys, so previously uploaded files and extraction artifacts remain accessible. Existing upload reservations keep their saved keys as well. No database migration or S3 copy is needed. Application-document and report paths are unchanged.

IAM examples include both `policies/*` and the existing `tenants/*` prefix. If your IAM policy currently allows only `tenants/*`, add the new policy prefix before uploading. Bucket-wide object permissions already cover both prefixes.

## Upload-first policy onboarding

The initial policy upload requires only the PDF (up to 20 MB). The existing reserve → signed private S3 PUT → checksum/metadata verification → finalize → BullMQ → Textract flow is preserved. Filename, MIME type, byte size, checksum and request key remain technical metadata. New reservations use internal SHA-derived identifiers and `upload_first=true`; these are not treated as business metadata. Existing metadata-bearing clients and original records remain supported.

After a saved normalized extraction exists, `EXTRACT_POLICY_METADATA` runs separately. It reads the saved artifact with its checksum, document ID, policy version and pipeline checks. Metadata retry never requests Textract. A scoped `policy_metadata` record stores the original extraction result, per-field candidates/evidence, resolved values, review issues, revision, source identity and processing state. Apply the generated `PolicyMetadataOnboarding` and `PolicyMetadataSecurity` migrations with `npm run db:migrate` before running the updated API/worker. No data reset is required.

The first extraction layer uses explicit labels, layout titles and table rows within bounded first pages. It preserves source element/block IDs, page, exact quoted source text, method and heuristic confidence. Missing values remain null; conflicting values, ambiguous numeric dates, invalid ranges, missing critical fields and low confidence require review. Optional absent fields do not require review. Critical fields are title, policy reference, version, loan product and effective-from date. There is no product catalog to map names to codes; the extracted explicit product value is retained.

`POLICY_METADATA_CONFIDENCE` defaults to 0.95, `POLICY_METADATA_MAX_PAGES` to 5 and `POLICY_METADATA_MAX_CHARACTERS` to 20000. These are operational heuristics, not measured model accuracy. If explicitly enabled with `POLICY_METADATA_LLM_ENABLED=true`, the provider uses the existing Bedrock credentials and `BEDROCK_METADATA_MODEL_ID` (falling back to the configured policy-answer model). It receives only bounded excerpts and unresolved critical fields. JSON, literal values, source IDs and exact quotes are validated; unlabelled model assignments cannot automatically pass the default confidence threshold. The attempt marker is persisted before invocation, preventing repeated paid calls on downstream retries, including uncertain provider failures. Such failures leave exception fields for human confirmation rather than silently making another model call. Bump the processing version for an intentional new extraction algorithm/model pass.

APIs under `/api/workbench/organizations/:organizationId/documents/:documentId`:

- `GET /metadata`: original extracted candidates, resolved values, confidence/evidence, quality warnings and approval requirements.
- `POST /metadata/retry` with `{}`: queue/resume only the metadata stage using saved source artifacts.
- `POST /metadata/review`: `{revision, corrections, reason, confirmExtraction}`. Only unresolved/conflicting fields can change. The revision prevents stale review writes. Original extracted evidence is immutable and corrections are appended to audit history with the previous/corrected values and unverified operator label.

Only accepted metadata and a parsed or explicitly reviewed source can continue to structure-aware chunking. Severe structural extraction warnings cannot be overridden by the metadata form. Completed chunks are accepted automatically after structural validation, without a chunk-by-chunk production approval screen. This acceptance is not source policy approval, executable-rule approval or lending eligibility. Existing embedding/retrieval behavior is not expanded by this feature.

Source approval remains explicit and separate. In development, `POLICY_APPROVAL_MODE=shared_operator` (the development default) permits the shared operator to approve its upload, with valid dates, validated source chunks and an explicit review reason. `independent` retains separation of duties. Production always requires independent review; current no-login production does not establish independent identities. The repository policy input is a boundary for future organization-specific governance, not a newly implemented tenant-admin UI. Rule review and activation safeguards are unchanged.

Database session scoping, RLS, composite source foreign keys and shared-workspace HTTP boundaries remain enforced. New metadata does not reintroduce authentication or organization selection. Audit records cover metadata extraction, automatic acceptance, corrections, failure and structural chunk acceptance; existing upload, Textract and policy approval events remain. Immutable source keys, raw artifacts and normalization are not rewritten.

Verified locally: generated migrations applied; upload-first form inspected in the browser; backend/frontend checks; synthetic PostgreSQL transaction exercised deterministic acceptance, review-only exceptions, replay, automatic chunks, strict/shared approval, preserved provenance/audit and no duplicate model fallback calls. Synthetic records were rolled back and storage/model/queue doubles were explicit. Real new-flow S3/Textract/Bedrock execution and production deployment still require separate acceptance. Earlier live Textract success does not prove this new onboarding path.

### Live policy processing progress

`GET /api/workbench/organizations/:organizationId/documents/:documentId/status` returns the persisted processing snapshot for a policy document: overall status, current stage, every stage's status/timestamps, the current message, failure detail, metadata status and review flag. `GET .../documents/:documentId/events` streams the same snapshot as server-sent events named `document.progress`, `document.completed`, `document.failed` or `document.review_required`. Both endpoints enforce the existing organization/membership boundary and reject borrower documents and removed policies.

PostgreSQL remains the authority. Workers write `underwriting.document_progress_stages` first, then publish the resulting snapshot with `job.updateProgress({ organizationId, event })`. The API process listens with one BullMQ `QueueEvents` instance on the existing policy queue; it only forwards validated notices and does not persist a second copy. Stage rows use `(organization_id, document_id, stage)` and cannot regress a completed/skipped stage. The existing `document_processing` attempt fencing and retry behavior are unchanged; retries reuse saved Textract, metadata and chunk artifacts and never reset completed stages.

SSE responses use `text/event-stream`, `private, no-cache, no-transform`, `X-Accel-Buffering: no`, a 15-second heartbeat comment and a 5-second client retry hint. Compression is bypassed for the events path. The server closes streams and the `QueueEvents` connection during shutdown. Responses do not include document contents, credentials, raw queue events or stack traces.

There is no durable event replay and no `Last-Event-ID` handling. Every new connection receives a fresh initial snapshot from PostgreSQL, so reopening or refreshing the page recovers the latest stage; processing continues if the client disconnects. Apply the generated `DocumentProgress` and `DocumentProgressSecurity` migrations before running this API/worker version. The security migration enables/forces RLS and grants `SELECT, INSERT, UPDATE` on the stage table to the runtime role.

Verified locally with synthetic PostgreSQL policy records and a live local API/Redis pair: status survived reconnect; the events response had the required headers without gzip; QueueEvents progress from a real BullMQ job produced `document.progress`; persisted review and failure stages produced `document.review_required` and `document.failed`; completion produced `document.completed`; a foreign organization was rejected. No Textract, model or S3 processing was executed for this verification.

### Removing a policy from the list

The policy table has a confirmed Delete action backed by `DELETE /api/workbench/organizations/:organizationId/documents/:documentId`. Owner/admin access is required. This records an audited removal and excludes the policy from active lists; original S3 files, extraction artifacts and historical records remain intact. It is not permanent data erasure. Approved policies must be retired first, and active extraction/metadata/chunk/embedding work blocks removal. Repeated deletes are idempotent. Removed policies reject new document writes, processing and approval; historical source downloads remain available by ID. Apply the generated `PolicyRemoval` and `PolicyRemovalSecurity` migrations before using the action.

### Consolidated policy review and applicability

The policy documents table exposes persisted approval, effective dates, metadata, processing and indexing state. `GET /organizations/:organizationId/policy-versions/:policyVersionId` returns the source version, valid review actions, approval mode, indexing readiness, recent immutable audit history and a bounded checksum-based comparison with the preceding related version. This comparison highlights changed text; it does not claim to classify regulatory significance.

`POST .../policy-versions/:policyVersionId/transition` supports `approve`, `request_correction`, `reject` and `retire`. Every action needs a review reason. Approval additionally needs valid dates, resolved metadata and the current accepted, fully embedded source. An optional `expectedMetadataRevision` rejects approvals based on stale metadata. A UUID `Idempotency-Key` binds retries to the original payload and reviewed revision; legacy callers without a key use a deterministic payload fingerprint. Changed payloads under an existing key fail. A transaction-level policy-family advisory lock and row lock serialize competing approvals. Audit events retain the version, actor (unverified in shared mode), reason, previous/resulting state, dates and replacement relationship. No rule is activated by a source approval.

A correction request reopens metadata editing only while the policy is unapproved. Original extracted candidates, quotes and page/block references remain immutable; resolved values and revisioned corrections are audited. Successful correction returns the source version to draft. Rejected sources remain retained and cannot be approved; an altered source must be uploaded as a new version.

Product scopes are derived only from explicit document metadata. Comma-, semicolon- or newline-separated declared products become individual scopes; missing/conflicting declarations still require review. Existing versions without the new array retain their original single-product scope. Approvals serialize across the same policy reference, and overlapping scopes cannot have conflicting start dates. A later version replaces only its matching product scopes when its effective date arrives. Earlier versions and their dates are not rewritten. Unrelated policy references are never superseded merely because their product matches. Applicability is resolved at query time, without lifecycle timer jobs.

The default policy question needs only a product and question. The server uses the current business date in Asia/Kolkata unless a historical date is supplied. Retrieval checks approval time, effective interval, retirement/removal time, replacement scopes and the current accepted embedding profile before ranking. Historical dates can still retrieve a subsequently retired or superseded version that was approved and applicable then. Legacy retired records without a reliable retirement timestamp are excluded rather than given an invented history. No eligible source returns `insufficient_evidence` without calling the answer model. Citations include the server-owned policy title/version, clause/page range and original document ID; quotations must match retrieved text. Citation checks do not measure semantic accuracy.

The worker starts indexing after validated chunks whenever an embedding provider is configured; indexing no longer depends on the local-workspace toggle. Failed OCR jobs can be retried through upload completion, saved metadata/chunks through metadata retry, and failed embeddings through the existing embedding request. Completed OCR is reused. `GET .../documents/:documentId/download?view=inline` provides a short-lived, verified PDF-only inline URL; default downloads remain attachments.

Apply `PolicyGovernance`, `PolicyGovernanceSecurity`, `PolicyProductScope` and `PolicyProductScopeSecurity` with `npm run db:migrate`. The schema diffs were generated by TypeORM; security migrations explicitly update existing immutable-source guards and column grants. Applied historical migrations are unchanged. The current shared-workspace/no-login choice remains: development approval is labelled shared/unverified, and production independent-review safeguards are not bypassed. Authentication and genuine maker-checker identity are not added by this feature.

Regression coverage includes future and historical applicability, partial product replacement, correction/rejection, duplicate uploads and approval requests, saved list status, unchanged source evidence, rule-activation separation, inline signing and actual exclusion of a competing PostgreSQL advisory lock. The PostgreSQL scenario uses an outer rollback with explicit storage/model/vector doubles and no AWS calls. It runs with `POLICY_GOVERNANCE_TEST_DATABASE_URL` or the existing `UNDERWRITING_TEST_DATABASE_URL`, restricted to loopback PostgreSQL. Live AWS/model acceptance and a multi-client approval load test are separate from these checks.
