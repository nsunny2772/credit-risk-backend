# Agentic Credit Risk Workbench — Backend

Single-workspace legacy borrower and policy monitoring API for credit-risk analysts. The service has no login or multi-workspace isolation. It serves synthetic borrower review cases, assessments, investigations, evidence requests, statement verification, and policy checks.

## Requirements

- Node.js 24
- PostgreSQL with the existing `credit_risk` schema provisioned separately
- Optional xAI API key and model for investigations

## Local development

```sh
npm ci
cp .env.example .env
npm run dev
```

The API listens on `http://127.0.0.1:3001` by default. Without a configured database, `/health` still succeeds and business endpoints return `503 DATABASE_UNAVAILABLE`.

## Configuration

| Variable                 | Default                    | Purpose                                       |
| ------------------------ | -------------------------- | --------------------------------------------- |
| `HOST`                   | `127.0.0.1`                | API bind address                              |
| `PORT`                   | `3001`                     | API port                                      |
| `ALLOWED_ORIGIN`         | `http://127.0.0.1:5173`    | Browser CORS origin                           |
| `RATE_LIMIT_WINDOW_MS`   | `900000`                   | Rate-limit window                             |
| `RATE_LIMIT_MAX`         | `100`                      | Requests per window                           |
| `TRUST_PROXY_HOPS`       | `0`                        | Express trust proxy hops                      |
| `LOG_LEVEL`              | `info` (`silent` in tests) | `error`, `warn`, `info`, `debug`, or `silent` |
| `DATABASE_URL`           | empty                      | Runtime PostgreSQL connection                 |
| `DATABASE_URL_UNPOOLED`  | empty                      | Migration connection (`npm run db:migrate`)   |
| `XAI_API_KEY`            | empty                      | xAI key for investigations                    |
| `XAI_MODEL`              | empty                      | xAI model for investigations                  |
| `INVESTIGATIONS_ENABLED` | `false`                    | Enable investigation writes                   |
| `EVIDENCE_ENABLED`       | `false`                    | Enable evidence request and statement writes  |

Credentials belong in ignored `.env` files. `.env.example` lists the supported keys with blank values.

## Policy PDF uploads

Set `AWS_REGION` and `S3_BUCKET_NAME` in the backend environment. The AWS SDK uses its default credential chain. The backend role needs `s3:PutObject` and `s3:GetObject` on the bucket's `policies/*` prefix. SSE-KMS buckets may also require KMS permissions.

Apply the TypeORM migrations before uploading, including the assembly-step migration for range extraction. The browser sends the filename, byte size and lowercase hexadecimal SHA-256 computed from the selected file to `POST /api/documents/policy`. The backend returns a document ID, a five-minute upload URL and the required headers.

```js
const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
const sha256 = Array.from(new Uint8Array(digest), (byte) =>
  byte.toString(16).padStart(2, "0"),
).join("");
const response = await fetch(apiUrl + "/api/documents/policy", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    originalName: file.name,
    fileSize: file.size,
    sha256,
  }),
});
if (!response.ok) throw new Error("Could not create upload");
const { documentId, uploadUrl, headers } = await response.json();
const upload = await fetch(uploadUrl, { method: "PUT", headers, body: file });
if (!upload.ok) throw new Error("S3 upload failed");
const completion = await fetch(
  apiUrl + "/api/documents/policy/" + documentId + "/complete",
  {
    method: "POST",
  },
);
if (!completion.ok) throw new Error("Could not verify upload");
```

Use the browser File directly for the PUT. The browser supplies Content-Length. S3 CORS must allow the frontend origin, PUT, and the Content-Type, x-amz-checksum-sha256 and If-None-Match headers.

Uploads are limited to 20 MiB. Completion verifies the S3 size, checksum, content type and PDF signature before setting the document’s process status to pending. The policy worker then validates and inspects the PDF with MuPDF.js. Successful inspection advances the record to native-text range extraction. Completed ranges advance to assembly, which validates coverage and boundary consistency, then writes a page-ordered JSONL artifact and validation report to S3. Successful assembly advances to chunking. Chunking writes a versioned JSONL artifact and report to S3, then advances to pending embedding. Abandoned requests leave pending records; configure a cleanup policy before production.

## Policy inspection worker

Set `REDIS_URL` in `.env` to a Redis URL (`redis://` or `rediss://`) alongside the existing database and S3 settings. Keep the URL private. The worker uses the same AWS SDK credential chain and needs `s3:GetObject` and `s3:PutObject` for policy objects, plus `s3:ListBucket` on the bucket restricted to the policy prefix for range reconciliation and `s3:AbortMultipartUpload` on policy objects for failed assembly cleanup. Configure an S3 lifecycle rule to abort incomplete multipart uploads.

Run the API and worker in separate terminals:

```sh
npm run dev
npm run dev:worker
```

For a compiled deployment, run `npm run build` and `npm run worker:policy` alongside the API. Completed uploads are queued under `credit_risk:policy-processing`. The worker verifies the source, inspects pages and records progress in `policy_documents`. A periodic database scan recovers pending inspections if publishing failed. The worker also writes a versioned S3 inspection manifest alongside the original PDF, containing page labels and contiguous ranges of up to 50 pages. Table and layout labels are heuristics. The worker dispatches native-text extraction for each range, with two neighboring pages of context on each side. Range results are saved independently in S3. Once all ranges are present, the document advances to pending assembly. Assembly writes `assembled-v1-{sha256}.jsonl` and `assembly-v1-{sha256}.json`. Nonblank pages without native text require review and fail assembly. The chunker groups complete extracted blocks under detected policy headings and records page ranges and section titles. Sections larger than 24,000 characters are divided at block boundaries. Only a single block exceeding that limit is split with LangChain.js into chunks of up to 12,000 characters with 150-character overlap. Heading detection is heuristic and table reconstruction remains pending. It verifies the assembled artifact checksum and page sequence before completing the chunk artifact. Outputs are `chunks-v1-{sha256}.jsonl` and `chunking-v1-{sha256}.json` alongside the source. Embedding and publishing remain pending. OCR and table reconstruction remain pending.

MuPDF.js is available under AGPL or a commercial license. Review [Artifex licensing](https://artifex.com/licensing) before distributing or deploying it.

The API currently has no login. Restrict access to upload endpoints before exposing them publicly. Never log or share presigned URLs.

## Background job failures

The worker retries transient failures up to three attempts with exponential backoff. Permanent failures and exhausted retries are recorded in a bounded Redis stream, `{credit_risk:policy-processing}:dlq`. The stream contains identifiers, category, attempt count and timestamp only. Failed BullMQ jobs are retained for up to seven days or 10,000 jobs, subject to BullMQ's lazy cleanup.

A structured error log is emitted when a new dead letter is recorded. Connect your log monitoring to alert an operator if external notifications are required. The worker also scans retained failed jobs to recover missed dead-letter writes.

To retry a failed policy inspection, call `POST /api/documents/policy/:documentId/retry`. The response includes whether the job was queued immediately. If Redis is temporarily unavailable, the worker's pending-document scan can enqueue it when connectivity returns. Failed inspection, extraction, assembly and chunking stages can be retried. Completed range artifacts are reused.

## API

All business routes are under `/api` and require no authentication.

- `GET /health`, `GET /health/live`, `GET /health/ready`
- `GET /api/borrowers`, `GET /api/borrowers/:borrowerId`
- `GET /api/cases/:caseId`, `GET /api/cases/:caseId/evidence`
- `GET /api/policies`
- `GET /api/portfolio`, `GET /api/review-queue`, `GET /api/activity`
- `GET /api/cases/:caseId/activity`
- `GET /api/cases/:caseId/investigation-events/:sequence`
- `GET /api/policies/configuration`
- `GET/POST /api/cases/:caseId/assessments`
- `GET /api/cases/:caseId/assessments/:assessmentId`
- `GET /api/investigations/capabilities`
- `GET /api/cases/:caseId/investigations`
- `GET /api/cases/:caseId/investigations/:runId`
- `POST /api/cases/:caseId/investigations`
- `POST /api/cases/:caseId/investigations/:runId/retry`
- `GET/POST /api/cases/:caseId/evidence-requests`
- `GET/POST /api/cases/:caseId/evidence-requests/:requestId/documents`
- `GET /api/cases/:caseId/documents/:documentId/content`
- `GET/POST /api/cases/:caseId/documents/:documentId/verifications`

Statement document uploads accept a single PNG up to 3 MB. Uploaded PNG bytes are validated and stored in the database; they are not parsed, chunked, or indexed automatically.

## Database

The legacy monitoring tables live in the `credit_risk` schema and are not created by the TypeORM migration history. The TypeORM migrations in `src/migrations/generated/` preserve historical schema changes and include a forward migration that drops the retired policy-document schema. Applied history must remain immutable; add forward migrations instead of editing old files.

```sh
npm run db:migration:show
npm run db:migrate
```

## Checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm run test
npm run build
```

`npm run check` runs lint, typecheck, tests, and the production build. Integration tests that need PostgreSQL skip unless their respective test database variables (`TEST_DATABASE_URL`, `EVIDENCE_TEST_DATABASE_URL`, `INVESTIGATION_TEST_DATABASE_URL`) are set.
