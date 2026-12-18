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
