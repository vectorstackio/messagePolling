# Messaging API

Internal messaging API for The Brilliant Club. A standalone, stateless Next.js service for tutor and pupil messaging, designed for horizontal scaling. The target workload is approximately 1,000 concurrent users polling every five seconds (200 polling requests per second); this is a design target, not a verified capacity figure.

## Technology and architecture

Node.js 24, Next.js 16 (App Router, standalone output), strict TypeScript 5, Mongoose 8, MongoDB, Zod, JSON Web Tokens, Pino and Vitest. Redocly validates the OpenAPI contract.

```text
src/
  app/api/       HTTP routes and health checks
  services/      Business logic and authorisation
  repositories/  Database queries and atomic updates
  models/        Mongoose schemas
  validation/    Zod request schemas
  types/         Shared TypeScript contracts
  lib/           Authentication, configuration, database, errors,
                 HTTP parsing, logging, DTOs and moderation
  jobs/          Moderation recovery job
storage/         Moderation blacklist
tests/          Unit and integration tests
docs/           OpenAPI specification
```

Routes authenticate requests, parse input and delegate to services. Services validate input, enforce room membership and coordinate repositories. Repositories encapsulate persistence. Explicit message DTOs prevent internal recovery data from leaking into responses. MongoDB connections are reused within each process; replicas do not share in-memory state.

## Local development

Prerequisites: Node.js 24.x, npm, a local MongoDB instance and an authorised local test dataset. Never connect integration tests to production or use live session tokens in development.

```bash
nvm use
npm ci
cp .env.example .env.local
```

Set `MONGODB_URI` (for example `mongodb://127.0.0.1:27017`), `MONGODB_DB_NAME` (your local development database) and `JWT_SECRET` (a local-only secret, generated with `openssl rand -hex 32`). Ensure `storage/blacklist.txt` exists and contains the approved moderation vocabulary. Keep secrets and database exports outside version control.

```bash
npm run dev
curl -i http://localhost:3000/api/health/live
curl -i http://localhost:3000/api/health/ready
```

For authenticated local requests, the existing `scripts/create-test-session.mjs` script creates a synthetic session in the configured local database. Use only against local development data; the synthetic user must have appropriate fixture membership to access rooms.

```bash
TOKEN=$(node --env-file=.env.local scripts/create-test-session.mjs)
curl -i -X POST http://localhost:3000/api/v01/rooms \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '[]'
unset TOKEN
```

An authenticated empty room array should return a validation error, not a successful room initialisation.

## Environment configuration

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | development | development, production or test |
| `MONGODB_URI` | Required | MongoDB connection string |
| `MONGODB_DB_NAME` | Required | Database name |
| `MONGODB_MAX_POOL_SIZE` | 20 | Maximum pool size per server per process |
| `MONGODB_MIN_POOL_SIZE` | 0 | Minimum pool size |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | 5000 | Server selection timeout |
| `MONGODB_CONNECT_TIMEOUT_MS` | 10000 | Connection establishment timeout |
| `JWT_SECRET` | Required | HS256 signing/verification secret |
| `LOG_LEVEL` | info | trace, debug, info, warn, error, fatal or silent |

Configuration is validated lazily and cached. Minimum pool size must not exceed maximum pool size. Use a standard `mongodb://` URI without OIDC or `timeoutMS` pending the security review below. These restrictions are deployment requirements, not currently enforced by the environment schema.

## API reference

See [OpenAPI specification](docs/openapi.yaml) for exact request and response schemas.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health/live` | Process liveness |
| GET | `/api/health/ready` | Database and blacklist readiness |
| POST | `/api/v01/rooms` | Initialise room membership |
| POST | `/api/v01/messages/initial` | Latest messages across rooms |
| GET | `/api/v01/messages/recent` | Incremental polling |
| GET | `/api/v01/messages` | Older message history |
| POST | `/api/v01/messages` | Create or replay a message |
| PATCH | `/api/v01/messages/read` | Batch read acknowledgements |
| PATCH | `/api/v01/messages/received` | Batch received acknowledgements |

Messaging responses use `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code": "...", "message": "..." } }`. Health responses have separate schemas. Responses are non-cacheable. Invalid input returns 400, invalid authentication 401, denied access 403, conflicts 409, oversized bodies 413, unexpected errors 500 and temporary service failures 503. Application error-handler 503 responses include `Retry-After: 5`; readiness 503 does not use that handler. The error type also reserves 404 and 429; this does not imply implemented rate limiting.

## Authentication and room membership

Messaging endpoints require `Authorization: Bearer <token>`. The API verifies HS256 JWTs, checks the corresponding database session and validates its active user and identity. Sender and acknowledgement identities come from the authenticated session, not client input.

Room IDs are `tutorId__pupilId` for private rooms and `tutorId__placementId` for group rooms. Room initialisation calculates membership from trusted placement and pupil-placement records, using active placements only. The server derives room type and member IDs. Subsequent requests check stored membership; missing membership denies access. Requests for multiple rooms require access to every requested room.

The client must initialise rooms even when cached messages exist. Verify that placement deactivation and session revocation prevent subsequent direct API access before production; stored membership is not automatically recalculated on every request.

## Client retrieval flow

1. POST `/api/v01/rooms` with an array of room metadata (unique room IDs).
2. POST `/api/v01/messages/initial` with `roomIds` and optional `limit`. The response contains per-room records, totals, history cursors and a server-generated polling `nextCursor`.
3. GET `/api/v01/messages/recent?roomIds=...&since=...` using the server cursor, not the client clock. Room IDs are comma-separated; URL-encode query parameters.
4. When `hasMore` is true, retain the original `since` and supply all three continuation fields (`until`, `afterUpdatedAt`, `afterId`) until the window is drained. Advance the polling cursor only when a new non-null `nextCursor` is returned. If `requiresInitialisation` is true, initialise again.
5. Merge repeated records by stable MongoDB `_id`; the two-second overlap intentionally permits duplicates. Avoid overlapping polls and back off on temporary failures.
6. Fetch older messages with GET `/api/v01/messages`, supplying `roomId`, optional `limit` and both `beforeCreatedAt` and `beforeId` from the history cursor, or neither for the first page. History uses descending `createdAt` and `_id` ordering.

Only moderated messages are returned by retrieval endpoints. Polling uses `updatedAt` to capture moderation and acknowledgement changes. Historical DTOs may omit fields such as the client-generated `id`; do not assume every legacy message has a UUID.

## Message creation and acknowledgements

POST `/api/v01/messages` accepts `id` (UUID v4), `roomId`, non-blank `text` and optional `files` (defaults to an empty array). Generate the UUID once per logical message and reuse it on retries. The server assigns sender identity, timestamps, room type and moderation status. A new message returns 201; a matching replay returns 200; conflicting reuse returns 409. Unique database indexes are essential for concurrent idempotency.

Acknowledgement endpoints accept `{ "messageIds": ["<MongoDB ObjectId>"] }`. These are database `_id` values, not client UUIDs. Duplicate IDs are normalised and deduplicated. Read acknowledgement also records receipt. Atomic `$addToSet` updates avoid lost concurrent acknowledgements and unnecessary timestamp changes. Responses contain `requestedCount`, `modifiedCount` and `unchangedCount`. All targets must be authorised before updates proceed; this is not a multi-document transaction.

## Limits

| Setting | Value |
|---|---:|
| Polling page size | 500 |
| Polling overlap | 2 seconds |
| Maximum polling window | 24 hours |
| Room initialisation batch | 250 rooms |
| Initial retrieval rooms | 250 |
| Initial/history default page size | 20 |
| Initial/history maximum page size | 50 |
| Initial retrieval total allowance | 2,000 messages |
| Initial retrieval concurrency | 5 |
| Acknowledgement batch | 500 IDs |
| Message text | 10,000 characters (JavaScript string length) |
| Attachments | 10 |

Initial retrieval requires distinct room count multiplied by requested limit to be at most 2,000. JSON body limits: rooms 256 KiB, initial retrieval 64 KiB, creation 128 KiB, acknowledgements 32 KiB. The bounded parser checks declared and actual byte counts. Infrastructure request limits, slow-body timeouts and rate limiting remain deployment work.

## Moderation and recovery

The blacklist is loaded from `storage/blacklist.txt`, compiled and cached per process. Message moderation checks configured words/phrases, number patterns, email addresses and links. Flagged messages are stored as `in moderation`; the staff moderation record contains escaped, highlighted text. Missing or invalid blacklist data fails closed for moderation. Restart/redeploy processes after blacklist changes.

MongoDB is currently standalone, so creating a message and its moderation record is not transactional. A flagged message carries internal recovery metadata until the moderation record is persisted. Recovery uses idempotent insert-only operations to avoid overwriting staff decisions. The recovery payload is excluded from public DTOs.

Run the local recovery job with:

```bash
npm run job:moderation-recovery
```

The job uses `.env.local`, processes a bounded batch and returns a non-zero exit status on failures. Review logs and investigate persistent failures; repeated failures can delay later records. Production scheduling and packaging of the job are not yet implemented.

## Database and indexes

Collections: `messages`, `rooms`, `blockedmessages`, `apisessions`, `placements` and `pupilplacements`. The standalone messages collection is the new API's source of truth; embedded historical room messages are not updated by this API. Confirm staff tooling compatibility before rollout.

Automatic index and collection creation are disabled. Manage indexes explicitly through reviewed database operations. Required access paths include session token, room ID/membership, active placement and pupil-placement lookups, message polling (`roomId`, `status`, `updatedAt`, `_id` as appropriate), history (`roomId`, `status`, `createdAt`, `_id`) and pending moderation recovery. Validate query plans on representative data. Existing tested polling index is `room_status_updatedAt` (`roomId`, `status`, `updatedAt`).

Before production, resolve duplicate string IDs without losing independent messages or moderation records. Preserve historical messages missing IDs unless a separate migration is approved. Establish partial unique ID indexes for messages, rooms and blocked messages after cleanup; do not blindly create unique indexes against dirty production data. Review legacy attachment metadata and staff moderation behaviour.

Development EC2 currently runs MongoDB 5.0.9, production EC2 6.0.7 and local Docker 8.0.34. The older servers are a compatibility and support constraint. Mongoose 8 is retained pending a coordinated upgrade. Local tests against MongoDB 8 do not establish compatibility with every target server.

## Testing and verification

```bash
npm run lint
npm run typecheck
npm test
npm run test:watch
npm run test:coverage
npm run test:integration
npm run verify
npm run lint:api
```

Integration tests require `.env.test.local` with the guarded local URI `mongodb://127.0.0.1:27017`, database `messaging_test`, a synthetic JWT secret and suitable pool settings. The setup clears and seeds fixture collections; never point it at a real database. The verification script runs lint, type generation/type checking, unit tests, integration tests and the production build. API linting is separate. Use `npm ci` and commit the lockfile for reproducibility.

## Health, logging and shutdown

Liveness reports process uptime and timestamp without contacting dependencies. Readiness checks MongoDB ping and blacklist loading, returning 200 when both are ready and 503 otherwise. The explicit ping `timeoutMS` option was removed during security review; connection timeouts are not equivalent to a command deadline. Configure and test bounded readiness behaviour before deployment.

Pino emits structured logs with sensitive fields redacted. Do not log tokens, pupil message contents, secrets or connection strings. Next.js standalone handles SIGTERM/SIGINT; local standalone shutdown testing confirmed an in-flight request could finish. Container and Kubernetes shutdown behaviour still needs verification. Recovery jobs explicitly disconnect from MongoDB.

## Security status and outstanding findings

As of 11 December 2026, npm audit reports critical findings for MongoDB driver 6.20.0 and its dependent Mongoose package (installed 8.24.13). Compatible cross-spawn and minimatch updates resolved the other findings. The audit remains non-clean.

| Advisory | Intended exposure reduction |
|---|---|
| [GHSA-qmhq-mh7j-xr7c](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) | Standard MongoDB URI, no SRV |
| [GHSA-77w5-j825-v4qm](https://github.com/advisories/GHSA-77w5-j825-v4qm) | No explicit `timeoutMS` usage; verify effective driver configuration |
| [GHSA-c5cf-gf4q-92vj](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) | No MongoDB OIDC authentication |

These are proposed exposure mitigations, not patches or a completed security assessment. Verify advisory applicability and deployment settings, upgrade to supported patched dependencies or obtain formal risk acceptance before production. Do not use `npm audit fix --force` without reviewing server and application compatibility. Review npm install-script policy for esbuild before CI setup.

Attachment upload/download is owned by a separate file application that stores content in S3. This API validates attachment metadata only; ownership, sharing permission, download authorisation, moderation visibility, file content checks and private storage have not been verified. Coordinate with the file API developer before rollout.

## Build and planned deployment

```bash
npm run build
mkdir -p .next/standalone/storage
cp storage/blacklist.txt .next/standalone/storage/blacklist.txt
HOSTNAME=127.0.0.1 PORT=3000 node --env-file=.env.local .next/standalone/server.js
```

The standalone server requires the blacklist in its runtime working directory. Docker packaging must explicitly include it and the separately built recovery job. The planned deployment is a non-root Docker image in ECR, GitHub Actions with AWS OIDC, and two stateless K3s replicas behind a Service and Traefik ingress on EC2. This is planned, not yet delivered. Use runtime secrets, not build-time credentials.

## Production checklist

- [ ] Resolve or formally assess outstanding dependency vulnerabilities and upgrade unsupported MongoDB servers.
- [ ] Reconcile duplicate IDs and establish required indexes; verify historical data and staff moderation compatibility.
- [ ] Verify session revocation, placement deactivation and room membership security end to end.
- [ ] Coordinate attachment security with the file application owner.
- [ ] Build and test non-root container, blacklist packaging and recovery job.
- [ ] Update client for server cursors, batched requests, UUIDs, scoped caches and non-overlapping polling.
- [ ] Configure ECR, K3s, ingress, secrets, probes, resource limits and scheduled recovery.
- [ ] Configure CI/CD, immutable image promotion and rollback.
- [ ] Load test one and two replicas at target concurrency; verify latency, database pools and failure recovery.
- [ ] Establish monitoring, alerting, operational runbook and rollout/rollback plan.
- [ ] Verify documentation and application against the final deployment configuration.

## Local Docker

The Dockerfile builds a Node.js 24 Debian slim image. The default command
starts the Next.js standalone server as the non-root `node` user. The same
image contains the moderation blacklist and the compiled recovery job.

### Build the image

From the repository root:

```bash
docker build --tag messaging-api:local .
```

### Connect the existing local MongoDB container

Create the network and attach `mongodb8` once. If both are already configured,
skip these commands.

```bash
docker network create --driver bridge messaging-local
docker network connect messaging-local mongodb8
```

MongoDB remains available to laptop processes at `127.0.0.1:27017`. Containers
on `messaging-local` use `mongodb8:27017`. This bridge is for local Docker
development. Set the database address for other environments at runtime.

### Configure and start the API

Create `.env.docker.local` in the repository root with `KEY=value` entries,
one per line. Use `.env.example` as the reference for configuration keys.
Supply `MONGODB_URI`, `MONGODB_DB_NAME` and `JWT_SECRET`, plus any optional
pool, timeout or logging overrides you need. In `MONGODB_URI`, use
`mongodb8:27017` as the host and port and retain any required authentication
and connection options. Use `MONGODB_DB_NAME=api` for the local development
database.

Keep `.env.docker.local` private (`chmod 600 .env.docker.local`). It is ignored
by Git and excluded from the Docker build context. Pass it at runtime with
`--env-file`.

```bash
docker run --detach \
  --name messaging-api \
  --network messaging-local \
  --env-file .env.docker.local \
  --publish 127.0.0.1:3001:3000 \
  messaging-api:local

curl --fail-with-body http://127.0.0.1:3001/api/health/live
curl --fail-with-body http://127.0.0.1:3001/api/health/ready
```

Liveness checks that the server responds. Readiness also checks MongoDB
connectivity and availability of the moderation blacklist. Authenticated
requests require a JWT and its matching active session in the configured
database. If the client logs in against a different database, its JWT can pass
signature verification while the API still returns HTTP 401. Rooms also need
membership established through `POST /api/v01/rooms` before polling.

Use `docker stop messaging-api` to stop the local API and
`docker start messaging-api` to start that same container again.

### Run the moderation recovery job

The job runs once and exits. It can update moderation records in the chosen
database. Use the isolated smoke-test database for a local packaging check:

```bash
docker run --rm \
  --network messaging-local \
  --env-file .env.docker.local \
  --env MONGODB_DB_NAME=messaging_docker_smoke \
  messaging-api:local \
  node jobs/moderationRecovery.cjs
```

A successful empty batch verifies startup, database access and clean exit.
Testing how pending moderation records are processed requires seeded data.

### Verification and outstanding issues

Local checks covered liveness, readiness, authenticated room initialisation
and polling, recovery job startup, database connectivity loss and restoration,
and completion of an in-flight request after SIGTERM. The measured image was
394 MB and the API used about 70 MiB of memory at idle on the laptop.

The tested image contains Mongoose 8.24.13 and MongoDB driver 6.20.0.
`npm audit --omit=dev` flagged the driver. The suggested forced fix would
upgrade to Mongoose 9, which requires a separate compatibility review for
the existing MongoDB servers. The audit finding and other production
readiness work remain open.
