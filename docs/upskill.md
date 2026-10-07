# Headless CMS Upskill Lab

This guide turns the headless CMS into a training lab for designing products whose users are developers: schemas that define schemas, draft and publish lifecycles, API keys, versioned public APIs, rate limits, and webhooks. It is written for a junior engineer working toward mid-level ownership: every claim points at a line you can open, and every exercise has a **Check** you can run or grep.

## Contents

1. [Before You Start](#before-you-start)
2. [System Map](#system-map)
3. [The Request Lifecycle](#the-request-lifecycle)
4. [Endpoint Catalog](#endpoint-catalog)
5. [Feature Traces](#feature-traces)
6. [Concept Chapters](#concept-chapters)
7. [Senior Review Findings](#senior-review-findings)
8. [Debugging Scenarios](#debugging-scenarios)
9. [Exercise Ladder](#exercise-ladder)
10. [Compared With The .NET Twin](#compared-with-the-net-twin)
11. [Interview Prep From This Code](#interview-prep-from-this-code)
12. [Verification Notes](#verification-notes)

## Before You Start

This repo is a standalone copy of `apps/30-headless-cms` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). It needs:

- `@learning/shared` ([packages/shared](https://github.com/elirc/newcodex3/tree/main/packages/shared)): `asyncRoute`, `errorHandler` ([http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts)), `requireAuth`, `SessionUser` ([rbac.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/rbac.ts)), `NotFoundError`, `ValidationError`, `ConflictError` ([errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts)).
- `../../../tsconfig.base.json` and the monorepo root `package.json`.
- PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`, [rateLimit.ts L4](../server/src/public-api/rateLimit.ts#L4)).

There are no tests and no migrations.

**Inferred commands (not run; from the newcodex3 root):**

| Goal | Command |
| --- | --- |
| Install | `npm install` |
| Run API (port 4030 unless `PORT`, [index.ts L26](../server/src/index.ts#L26)) | `npm run dev -w @learning/headless-cms-server` |
| Run UI | `npm run dev -w @learning/headless-cms-client` |
| Seed (destructive; prints a demo API key, [seed.ts L27-L28](../server/prisma/seed.ts#L27-L28)) | `npm run seed -w @learning/headless-cms-server` |

Exercises use `grep` and `node --test` on logic copied from the source. `validateEntryData`, `signWebhookPayload`, the key format, and the backoff formula are all pure.

## System Map

```text
client/src/App.tsx                 static Article schema, local Publish toggle, sample curl text

server/src/index.ts                helmet, cors, json(2mb), demo user (roles: ["admin"]), errorHandler
  -> /api/content-types            list + create          (requireAuth, space member)
  -> /api/entries                  create, update, publish, unpublish   (requireAuth, space member)
       -> content-types/schema.ts  parseContentTypeDefinition, validateEntryData
       -> webhooks/service.ts      enqueuePublishWebhooks (outbox rows)
  -> /api/api-keys                 create                 (requireAuth only)
  -> /api/webhooks                 register (requireAuth only), deliver (no auth)
  -> /public                       GET /:version/spaces/:spaceSlug/entries/:contentTypeApiId
       -> api-keys/service.ts      authenticateApiKey (prefix + hash), lastUsedAt
       -> public-api/rateLimit.ts  Redis fixed window, 120 per minute per key
       -> public-api/service.ts    listPublishedEntries
```

File inventory (`wc -l`):

| File | Lines | Role |
| --- | --- | --- |
| [server/src/index.ts](../server/src/index.ts) | 26 | Wiring and demo identity |
| [server/src/content-types/schema.ts](../server/src/content-types/schema.ts) | 45 | Meta-schema and entry validation |
| [server/src/content-types/service.ts](../server/src/content-types/service.ts) | 21 | Content-type persistence |
| [server/src/content-types/routes.ts](../server/src/content-types/routes.ts) | 17 | Content-type routes |
| [server/src/entries/service.ts](../server/src/entries/service.ts) | 47 | Entry lifecycle |
| [server/src/entries/routes.ts](../server/src/entries/routes.ts) | 26 | Entry routes |
| [server/src/api-keys/service.ts](../server/src/api-keys/service.ts) | 26 | Key creation and authentication |
| [server/src/api-keys/routes.ts](../server/src/api-keys/routes.ts) | 13 | Key route |
| [server/src/public-api/routes.ts](../server/src/public-api/routes.ts) | 28 | Public endpoint |
| [server/src/public-api/service.ts](../server/src/public-api/service.ts) | 17 | Published entry query |
| [server/src/public-api/rateLimit.ts](../server/src/public-api/rateLimit.ts) | 11 | Per-key throttle |
| [server/src/webhooks/service.ts](../server/src/webhooks/service.ts) | 49 | Enqueue, sign, deliver |
| [server/src/webhooks/routes.ts](../server/src/webhooks/routes.ts) | 19 | Register and deliver |
| [server/prisma/schema.prisma](../server/prisma/schema.prisma) | 122 | 9 models, 2 enums |

## The Request Lifecycle

[index.ts](../server/src/index.ts): `helmet()` ([L12](../server/src/index.ts#L12)), CORS ([L13](../server/src/index.ts#L13)), `express.json({ limit: "2mb" })` ([L14](../server/src/index.ts#L14)), demo identity with `roles: ["admin"]` for everyone ([L15-L18](../server/src/index.ts#L15-L18)), five routers ([L20-L24](../server/src/index.ts#L20-L24)), `errorHandler` ([L25](../server/src/index.ts#L25)).

Two authentication models coexist:

| Surface | Identity | Authorization |
| --- | --- | --- |
| Admin API (`/api/*`) | `x-user-id` header, default `cms-user-1` | `SpaceMember` row for content types and entries; **nothing** for API keys and webhooks |
| Public API (`/public/*`) | `Authorization: Bearer cms_...` | Key must be unrevoked and belong to the requested space; scopes are not checked |

`SpaceMember.role` ([schema.prisma L48](../server/prisma/schema.prisma#L48)) is stored (`owner` in the seed) but never read; every member can do everything.

### Error to status mapping

| Error | Thrown at | Status |
| --- | --- | --- |
| Not a member of the space | [content-types/service.ts L9](../server/src/content-types/service.ts#L9), [entries/service.ts L10](../server/src/entries/service.ts#L10) | 404 `Space` |
| Duplicate field ids | [schema.ts L22](../server/src/content-types/schema.ts#L22) | 400 |
| Entry data invalid | [schema.ts L44](../server/src/content-types/schema.ts#L44) | 400 with `meta.errors` per field |
| Content type or entry missing | [entries/service.ts L16](../server/src/entries/service.ts#L16), [L26](../server/src/entries/service.ts#L26), [public-api/service.ts L8](../server/src/public-api/service.ts#L8) | 404 |
| Unknown public API version | [public-api/routes.ts L10-L13](../server/src/public-api/routes.ts#L10-L13) | 404 `API_VERSION_NOT_FOUND` |
| Missing Authorization header | [L14-L18](../server/src/public-api/routes.ts#L14-L18) | 401 `API_KEY_REQUIRED` |
| Wrong or revoked key | [api-keys/service.ts L23](../server/src/api-keys/service.ts#L23) | **404** `API key` (401 fits better) |
| Rate limit | [rateLimit.ts L10](../server/src/public-api/rateLimit.ts#L10) | **409** (429 is standard) |
| Key valid for another space | [public-api/routes.ts L21-L24](../server/src/public-api/routes.ts#L21-L24) | 404 `SPACE_NOT_FOUND` |
| zod failure in any admin route or content-type schema | `.parse` | **500** |
| Duplicate `apiId` or entry slug | Prisma `P2002` | **500** |

## Endpoint Catalog

| Method + path | Lines | Auth | Service |
| --- | --- | --- | --- |
| `GET /api/content-types/:spaceId` | [content-types/routes.ts L8-L10](../server/src/content-types/routes.ts#L8-L10) | member | `listContentTypes` |
| `POST /api/content-types` | [L12-L15](../server/src/content-types/routes.ts#L12-L15) | member | `createContentType` |
| `POST /api/entries` | [entries/routes.ts L8-L11](../server/src/entries/routes.ts#L8-L11) | member | `createEntry` |
| `PUT /api/entries/:entryId` | [L13-L16](../server/src/entries/routes.ts#L13-L16) | member | `updateEntry` |
| `POST /api/entries/:entryId/publish` | [L18-L20](../server/src/entries/routes.ts#L18-L20) | member | `publishEntry` |
| `POST /api/entries/:entryId/unpublish` | [L22-L24](../server/src/entries/routes.ts#L22-L24) | member | `unpublishEntry` |
| `POST /api/api-keys` | [api-keys/routes.ts L8-L11](../server/src/api-keys/routes.ts#L8-L11) | **any user** | `createApiKey` |
| `POST /api/webhooks` | [webhooks/routes.ts L10-L13](../server/src/webhooks/routes.ts#L10-L13) | **any user** | inline `webhookEndpoint.create` |
| `POST /api/webhooks/deliver` | [L15-L17](../server/src/webhooks/routes.ts#L15-L17) | **none** | `deliverPendingWebhooks` |
| `GET /public/:version/spaces/:spaceSlug/entries/:contentTypeApiId` | [public-api/routes.ts L9-L26](../server/src/public-api/routes.ts#L9-L26) | API key | `listPublishedEntries` |

Not present: update or delete content types, read one entry (admin or public), list or revoke API keys, list webhook deliveries, archive entries.

## Feature Traces

### Trace 1: Define a content type

`POST /api/content-types` with `{ "spaceId": "...", "apiId": "article", "name": "Article", "schema": { "version": 1, "fields": [{ "id": "title", "type": "text", "label": "Title", "required": true, "maxLength": 120 }] } }`:

1. zod with `schema: z.unknown()` ([content-types/routes.ts L13](../server/src/content-types/routes.ts#L13)).
2. Membership check ([content-types/service.ts L13](../server/src/content-types/service.ts#L13)), then `parseContentTypeDefinition` ([L14](../server/src/content-types/service.ts#L14)): the discriminated union ([schema.ts L4-L9](../server/src/content-types/schema.ts#L4-L9)), at least one field ([L13](../server/src/content-types/schema.ts#L13)), unique field ids ([L21-L22](../server/src/content-types/schema.ts#L21-L22)).
3. Store the parsed (normalized) definition ([content-types/service.ts L15](../server/src/content-types/service.ts#L15)). `apiId` has no format rule; it becomes a URL path segment in the public API.

### Trace 2: Create, edit, publish an entry

1. `POST /api/entries` ([entries/service.ts L13-L22](../server/src/entries/service.ts#L13-L22)): membership, look up the content type by `(spaceId, apiId)`, re-parse its schema, `validateEntryData`, insert with status `DRAFT` and version 1.
2. `PUT /api/entries/:id` ([L24-L30](../server/src/entries/service.ts#L24-L30)): load, membership, validate, then update `data`, **increment `version`, and set status `DRAFT`**. Editing a published entry therefore removes it from the public API until it is published again (Finding 5).
3. `POST /:id/publish` ([L32-L40](../server/src/entries/service.ts#L32-L40)): validate the stored data against the **current** schema ([L36](../server/src/entries/service.ts#L36)), set `PUBLISHED` and `publishedAt` ([L37](../server/src/entries/service.ts#L37)), then write one delivery row per matching webhook endpoint ([L38](../server/src/entries/service.ts#L38)). The status update and the delivery rows are separate statements without a transaction.
4. `POST /:id/unpublish` ([L42-L47](../server/src/entries/service.ts#L42-L47)) returns the entry to `DRAFT` and clears `publishedAt`. No webhook event is emitted.

`validateEntryData` ([schema.ts L26-L45](../server/src/content-types/schema.ts#L26-L45)) checks required fields, string-ness for `text` and `assetUrl`, `minLength`/`maxLength` for `text`, an `https://` prefix for `assetUrl`, and `typeof` for `number` and `boolean`. It does **not** check `min`/`max` on numbers (declared at [L6](../server/src/content-types/schema.ts#L6)), and it does not reject keys that are not fields, so undeclared data is stored and later published.

### Trace 3: Mint an API key

`POST /api/api-keys` with `{ "spaceId": "...", "name": "Docs site" }` ([api-keys/service.ts L11-L18](../server/src/api-keys/service.ts#L11-L18)):

1. `raw = "cms_" + base64url(32 random bytes)`: 47 characters, 256 bits of entropy ([L12](../server/src/api-keys/service.ts#L12)).
2. `prefix = raw.slice(0, 12)`: `cms_` plus 8 random characters ([L13](../server/src/api-keys/service.ts#L13)), stored `@unique` ([schema.prisma L90](../server/prisma/schema.prisma#L90)). Its job is to identify a key in UIs and logs without revealing it.
3. Store `sha256(raw)` as `keyHash` ([L15](../server/src/api-keys/service.ts#L15)); scopes default to `["content:read"]`.
4. Return `{ apiKey, raw }` ([L17](../server/src/api-keys/service.ts#L17)): the raw key once, plus the full row including `keyHash`.

The route checks `requireAuth` but not membership in `spaceId` (Finding 1).

### Trace 4: A developer reads content

`GET /public/v1/spaces/docs-site/entries/article` with `Authorization: Bearer cms_...` ([public-api/routes.ts L9-L26](../server/src/public-api/routes.ts#L9-L26)):

1. Only `v1` is served; anything else is a 404 with a machine-readable code ([L10-L13](../server/src/public-api/routes.ts#L10-L13)).
2. Strip `"Bearer "` from the header ([L14](../server/src/public-api/routes.ts#L14)); missing header is 401.
3. `authenticateApiKey` ([api-keys/service.ts L20-L26](../server/src/api-keys/service.ts#L20-L26)): look up by `prefix` **and** `keyHash` and `revokedAt: null`, include the space, and write `lastUsedAt` on every request ([L24](../server/src/api-keys/service.ts#L24)).
4. Rate limit by prefix: 120 per fixed 60-second window ([rateLimit.ts L6-L11](../server/src/public-api/rateLimit.ts#L6-L11)).
5. The key's space must match the URL's space ([L21-L24](../server/src/public-api/routes.ts#L21-L24)), so a key for one space cannot read another.
6. `listPublishedEntries` ([public-api/service.ts L6-L17](../server/src/public-api/service.ts#L6-L17)) returns every published entry of that type, newest first, projected to `id`, `slug`, `data`, `version`, `publishedAt`. No pagination, no field selection.

### Trace 5: Webhook delivery

Registration (`POST /api/webhooks`, [webhooks/routes.ts L10-L13](../server/src/webhooks/routes.ts#L10-L13)) stores a URL, a secret of at least 16 characters, and event names. On publish, `enqueuePublishWebhooks` ([webhooks/service.ts L6-L11](../server/src/webhooks/service.ts#L6-L11)) inserts a `PENDING` delivery for each active endpoint subscribed to `entry.published`. Nothing runs delivery automatically; `POST /api/webhooks/deliver` (no auth) calls `deliverPendingWebhooks` ([L17-L49](../server/src/webhooks/service.ts#L17-L49)):

1. Take up to 25 `PENDING` or `FAILED` deliveries whose `nextAttemptAt` has passed, oldest first ([L18-L23](../server/src/webhooks/service.ts#L18-L23)); the `[status, nextAttemptAt]` index ([schema.prisma L121](../server/prisma/schema.prisma#L121)) serves this query.
2. For each, sequentially: compute `HMAC-SHA256(secret, JSON.stringify(payload))` ([L27](../server/src/webhooks/service.ts#L27), [L13-L15](../server/src/webhooks/service.ts#L13-L15)), `POST` a body of `JSON.stringify({ event, payload })` with header `x-cms-signature` ([L28-L32](../server/src/webhooks/service.ts#L28-L32)).
3. 2xx: mark `SENT` and count the attempt ([L34](../server/src/webhooks/service.ts#L34)). Anything else or a network error: mark `FAILED`, store the message, and schedule `now + min(2^attempts minutes, 60 minutes)` ([L36-L45](../server/src/webhooks/service.ts#L36-L45)).

## Concept Chapters

### 1. Schemas that define schemas

The CMS stores **two levels** of schema. The meta-schema (`contentTypeSchema`, [schema.ts L11-L14](../server/src/content-types/schema.ts#L11-L14)) is TypeScript and zod, fixed at deploy time. Content-type definitions are **data**, created by users and validated by the meta-schema. Entries are validated by a definition loaded from the database ([entries/service.ts L17-L18](../server/src/entries/service.ts#L17-L18)).

What makes this hard is evolution at both levels:

- Adding a field type means editing the union ([L4-L9](../server/src/content-types/schema.ts#L4-L9)), the validator ([L35-L42](../server/src/content-types/schema.ts#L35-L42)), and any UI, the same "touch every layer" problem as app 23.
- Changing a content type (no endpoint exists yet) would make existing entries invalid against the new definition. Because publish re-validates against the current definition ([L36](../server/src/entries/service.ts#L36)), a schema change can block republishing old entries. The `version` field in the definition ([schema.ts L12](../server/src/content-types/schema.ts#L12)) is the hook for migrations, unused today.

### 2. API key design

The key design here is close to what production developer platforms use:

| Property | This code |
| --- | --- |
| Recognizable format | `cms_` prefix, so secret scanners and humans can spot leaked keys |
| Entropy | 32 random bytes (256 bits) |
| Storage | SHA-256 only; a fast hash is appropriate because the input is long and random |
| Lookup | By `prefix` and `keyHash`, both indexed (`@unique`) |
| Display | Plaintext returned once at creation |
| Revocation | `revokedAt` column honoured at lookup ([api-keys/service.ts L22](../server/src/api-keys/service.ts#L22)), but no endpoint sets it |
| Scopes | Stored ([schema.prisma L92](../server/prisma/schema.prisma#L92)), never enforced |
| Usage tracking | `lastUsedAt` updated on every request: one database write per read request |

Why hash rather than encrypt? Hashing means the server never needs the plaintext again; a database leak exposes nothing usable. Encryption would only be needed if the server had to show the key again, which is exactly the capability you do not want.

### 3. Versioning a public API

The public route takes the version as a path parameter and refuses anything but `v1` with a specific error code ([public-api/routes.ts L10-L13](../server/src/public-api/routes.ts#L10-L13)), and passes `apiVersion: "v1"` down to the service, which echoes it in the response and uses a fixed projection ([public-api/service.ts L13-L16](../server/src/public-api/service.ts#L13-L16)). That projection is the actual contract: internal columns (`spaceId`, `contentTypeId`, `status`, timestamps other than `publishedAt`) are not exposed, so they can change without breaking clients. A `v2` would add a new projection function rather than a new controller. The weak spot is that `data` is passed through verbatim, so whatever editors store, including undeclared keys (Trace 2), becomes part of the public contract.

### 4. Webhooks: outbox, signing, retries

The publish path writes delivery rows instead of calling endpoints directly, which is the outbox pattern: the publish request is never slowed or failed by a customer's slow server. The delivery loop then has four properties to check against any webhook system:

- **What exactly is signed.** The HMAC covers `JSON.stringify(payload)` but the HTTP body is `JSON.stringify({ event, payload })` (verified that the two signatures differ). Receivers normally verify by computing the HMAC of the raw body; here that fails, and the only way to verify is to parse the body, re-serialize `payload` with identical key order, and hope it matches. Sign the exact bytes you send.
- **Replay protection.** No timestamp is signed, so a captured request can be replayed forever. Common practice: sign `timestamp + "." + body` and reject old timestamps.
- **Retry schedule.** `min(60,000 x 2^attempts, 3,600,000)` ms gives 2, 4, 8, 16, 32, then 60 minutes for every later attempt (verified). There is no maximum attempt count, so a dead endpoint is retried hourly forever.
- **At-least-once delivery.** Two concurrent calls to `/deliver` select the same rows and both send. Receivers must dedupe by a delivery id, which the body does not include. Claim rows first (`UPDATE ... SET status = 'SENDING' WHERE id = ... AND status IN (...)`) or use `SELECT ... FOR UPDATE SKIP LOCKED`.

### 5. Draft and published views

This schema has **one** `data` column per entry and a status flag. That forces a choice the code makes implicitly: editing sets the entry back to `DRAFT` ([entries/service.ts L29](../server/src/entries/service.ts#L29)), so the public sees nothing while an editor works. Production CMSs keep the published snapshot separately (a `publishedData` column or an `EntryVersion` table) so editors can draft changes to live content. The existing `version` counter would naturally key such snapshots.

## Senior Review Findings

**1. Anyone can mint an API key for any space.** [api-keys/routes.ts L8-L11](../server/src/api-keys/routes.ts#L8-L11) only requires a user, and `createApiKey` takes `spaceId` from the body without a membership check. A key for another space reads all its published content and passes the space check at [public-api/routes.ts L21](../server/src/public-api/routes.ts#L21) because it genuinely belongs to that space. *Fix:* `assertSpaceMember` (ideally owner role) before creating keys.

**2. Anyone can subscribe a webhook to any space, and the URL is unrestricted.** [webhooks/routes.ts L10-L13](../server/src/webhooks/routes.ts#L10-L13) has the same missing membership check, so publish events for other spaces can be redirected to an attacker. `z.string().url()` accepts `http://` and internal addresses, and the server later `fetch`es them ([webhooks/service.ts L28](../server/src/webhooks/service.ts#L28)): a server-side request forgery vector. *Fix:* membership check; require `https`; resolve and block private and link-local address ranges at delivery time.

**3. The delivery trigger is unauthenticated.** `POST /api/webhooks/deliver` ([L15-L17](../server/src/webhooks/routes.ts#L15-L17)) has no `requireAuth`. Anyone can drive outbound requests and, with concurrent calls, cause duplicate sends. *Fix:* run delivery from a worker, not an HTTP route; if a route is needed, protect it.

**4. The webhook signature does not cover the body that is sent.** Concept 4. Verified with `node:crypto`. *Fix:* compute the body string once and sign that string, with a timestamp.

**5. Editing a published entry unpublishes it.** [entries/service.ts L29](../server/src/entries/service.ts#L29). *Fix:* separate published snapshots (Concept 5).

**6. API key scopes are never enforced.** `grep -rn scopes server/src` shows only creation. A key created with `scopes: []` still reads content. *Fix:* require `content:read` in the public route; reject unknown scope strings at creation.

**7. Keys cannot be revoked.** `revokedAt` is checked ([api-keys/service.ts L22](../server/src/api-keys/service.ts#L22)) but never set; there is no list or revoke endpoint. *Fix:* `DELETE /api/api-keys/:id` setting `revokedAt`, scoped to members.

**8. Number bounds and unknown fields are not validated.** `min`/`max` on `number` fields are accepted by the meta-schema ([schema.ts L6](../server/src/content-types/schema.ts#L6)) and ignored by the validator; `maxLength: 0` is ignored because `0` is falsy ([L38](../server/src/content-types/schema.ts#L38)); `minLength > maxLength` is accepted and makes every value invalid; undeclared keys pass through. All verified with `node --test`. *Fix:* enforce bounds with `!== undefined` checks, add a `superRefine` for min/max consistency, and strip or reject undeclared keys.

**9. Retries never stop, and concurrent delivery double-sends.** Concept 4. *Fix:* `maxAttempts` with a dead-letter status, row claiming, a timeout on `fetch`, and a delivery id header.

**10. Publish and its outbox rows are not atomic, and republishing duplicates events.** [entries/service.ts L37-L38](../server/src/entries/service.ts#L37-L38) are separate writes; a crash between them loses the event. Publishing an already-published entry enqueues another `entry.published` with the same version. *Fix:* one `$transaction`; skip or mark republishes.

**11. Wrong keys are 404 and rate limits are 409.** [api-keys/service.ts L23](../server/src/api-keys/service.ts#L23), [rateLimit.ts L10](../server/src/public-api/rateLimit.ts#L10). For a developer-facing API, standard codes (401, 429 with `Retry-After`) are part of the product. *Fix:* dedicated error classes.

**12. Every public read writes to the database.** `lastUsedAt` is updated per request ([api-keys/service.ts L24](../server/src/api-keys/service.ts#L24)). At 120 requests per minute per key that is a write per read. *Fix:* update at most once per minute (compare before writing) or record usage in Redis.

**13. The public list is unbounded.** No `take` in [public-api/service.ts L9-L12](../server/src/public-api/service.ts#L9-L12). *Fix:* cursor pagination (the shared package has `encodeCursor`/`decodeCursor`) with a documented maximum page size.

**14. Roles exist but are ignored.** `SpaceMember.role` is never read, and the session role is always `admin` ([index.ts L16](../server/src/index.ts#L16)). Editors can do everything owners can, including (once Findings 1 and 2 are fixed) minting keys and webhooks. *Fix:* owner-only key and webhook management.

**15. Validation failures and duplicates are 500s.** zod `.parse` in every admin route and in `parseContentTypeDefinition`; Prisma `P2002` for duplicate `apiId` ([schema.prisma L64](../server/prisma/schema.prisma#L64)) or entry slug ([L81](../server/prisma/schema.prisma#L81)).

**16. Key-creation responses include the hash.** [api-keys/service.ts L17](../server/src/api-keys/service.ts#L17) returns the full row with `keyHash`. Not exploitable on its own (SHA-256 of a 256-bit secret), but it is not data a client needs. *Fix:* return `{ id, name, prefix, scopes, raw }`.

## Debugging Scenarios

**"A partner says our webhook signatures never verify."** They are hashing the raw body; the server signed only `payload` (Finding 4). Reproduce with Exercise 9.

**"An article disappeared from the public site while someone was fixing a typo."** The edit set it to `DRAFT` (Finding 5).

**"A webhook endpoint that's been down for a week still gets hourly retries."** No maximum attempts (Finding 9).

**"Partners received the same event twice."** Two `/deliver` calls overlapped, or the entry was published twice (Findings 9 and 10).

**"A key with no scopes can read content."** Scopes are not enforced (Finding 6).

**"The public API returns 404 for a key I just created."** Check the space slug in the URL: a key is bound to the space it was created for, and a mismatch is also a 404 ([public-api/routes.ts L21-L24](../server/src/public-api/routes.ts#L21-L24)). Also check you sent `Bearer ` with a capital B: the code strips exactly `"Bearer "` ([L14](../server/src/public-api/routes.ts#L14)).

**"Developers get 409 under load."** That is the rate limiter (Finding 11), 120 per minute per key.

## Exercise Ladder

### Level 1: Read and locate

**Exercise 1: Routes without membership checks.**
**Check:** `grep -rn "assertSpaceMember" server/src` prints 8 lines (3 in `content-types/service.ts`, 5 in `entries/service.ts`, each file counting its own copy of the definition); neither `api-keys/` nor `webhooks/` appears.

**Exercise 2: Scopes and revocation.**
**Check:** `grep -rn "scopes\|revokedAt" server/src` prints 4 lines: three about creating scopes in `api-keys/` and the `revokedAt: null` lookup at `api-keys/service.ts:22`.

**Exercise 3: The one unauthenticated admin route.**
**Check:** `grep -n "router.post" server/src/webhooks/routes.ts` prints lines 10 and 15; only line 10 contains `requireAuth`.

### Level 2: Run the pure logic

Create `cms.test.mjs`:

```js
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
class ValidationError extends Error { constructor(m, meta) { super(m); this.meta = meta; } }

// content-types/schema.ts L26-L45
function validateEntryData(definition, data) {
  const errors = {};
  for (const field of definition.fields) {
    const value = data[field.id];
    if (field.required && (value === undefined || value === null || value === "")) { errors[field.id] = "Required"; continue; }
    if (value === undefined || value === null || value === "") continue;
    if (field.type === "text" || field.type === "assetUrl") {
      if (typeof value !== "string") errors[field.id] = "Expected string";
      if (typeof value === "string" && field.type === "text" && field.minLength && value.length < field.minLength) errors[field.id] = "Too short";
      if (typeof value === "string" && field.type === "text" && field.maxLength && value.length > field.maxLength) errors[field.id] = "Too long";
      if (typeof value === "string" && field.type === "assetUrl" && !value.startsWith("https://")) errors[field.id] = "Expected https URL";
    }
    if (field.type === "number" && typeof value !== "number") errors[field.id] = "Expected number";
    if (field.type === "boolean" && typeof value !== "boolean") errors[field.id] = "Expected boolean";
  }
  if (Object.keys(errors).length) throw new ValidationError("Entry data is invalid", { errors });
}
// webhooks/service.ts L13-L15
const signWebhookPayload = (secret, payload) => crypto.createHmac("sha256", secret).update(JSON.stringify(payload)).digest("hex");
// seed.ts L23
const article = { version: 1, fields: [{ id: "title", type: "text", label: "Title", required: true }, { id: "body", type: "text", label: "Body", required: true }] };
```

**Exercise 4: The seed entry.**
**Check:** `validateEntryData(article, { title: "Hello World", body: "Welcome to the CMS." })` does not throw, and neither does the same call with an extra `secretDraftNote` key (Finding 8).

**Exercise 5: Unenforced bounds.**
**Check:** with a `number` field `{ min: 1, max: 5 }`, the value `999` passes; a `text` field with `maxLength: 0` accepts `"long text"`; a `text` field with `minLength: 5, maxLength: 2` rejects both `"abc"` and `"abcdef"`.

**Exercise 6: Key anatomy.**
**Check:** `` const raw = `cms_${crypto.randomBytes(32).toString("base64url")}` `` has length 47, and `raw.slice(0, 12)` has length 12 and starts with `cms_`.

**Exercise 7: The backoff table.**
**Check:** `[1, 2, 3, 4, 5, 6, 10].map((a) => Math.min(60_000 * 2 ** a, 3_600_000) / 60_000)` deep-equals `[2, 4, 8, 16, 32, 60, 60]`.

**Exercise 8: Header parsing.**
**Check:** with `parse = (h) => h?.replace("Bearer ", "")`: `"Bearer cms_abc"` and `"cms_abc"` both give `"cms_abc"`, while `"bearer cms_abc"` is returned unchanged (and would then fail lookup).

### Level 3: Reproduce and fix findings

**Exercise 9: The signature mismatch.** Goal: reproduce Finding 4.
**Check:** with a 16-character secret and `payload = { entryId: "e1", contentType: "article", slug: "hello-world", version: 1 }`, `signWebhookPayload(secret, payload)` is not equal to the HMAC of `JSON.stringify({ event: "entry.published", payload })`. Then write `buildDelivery(secret, event, payload, timestamp)` returning `{ body, signature }` where `signature` is the HMAC of `` `${timestamp}.${body}` ``, and a `verify` that recomputes it from the raw body string and rejects timestamps older than 5 minutes.

**Exercise 10: Strict entry validation.** Goal: fix Finding 8.
**Check:** your `validateEntryDataStrict` rejects `999` for `{ min: 1, max: 5 }`, rejects `"x"` for `maxLength: 0`, rejects an undeclared key with `"Unknown field"`, and still accepts the seed entry.

**Exercise 11: Retry policy with a ceiling.** **Check:** your `nextAttempt(attempts, now)` returns `null` once `attempts >= 8` (dead letter), adds random jitter of up to 10% to the delay, and for attempts 1 to 7 stays within `[0.9, 1.1]` times the original schedule.

**Exercise 12: Scope check.** **Check:** your `requireScope(apiKey, "content:read")` throws a 403-style error for `scopes: []` and `scopes: ["webhooks:write"]` and passes for `["content:read"]`.

### Level 4: Design on paper (no source edits)

**Exercise 13: Published snapshots.** **Check:** your design adds `publishedData Json?` and `publishedVersion Int?` (or an `EntryVersion` table), makes `PUT` update only the draft, makes publish copy draft to published, and makes the public API read only the published snapshot.

**Exercise 14: Delivery worker.** **Check:** your worker claims rows with `FOR UPDATE SKIP LOCKED` (raw SQL), sends with `AbortSignal.timeout`, includes a `x-cms-delivery-id` header receivers can dedupe on, and moves rows to a dead-letter status after the maximum attempts.

**Exercise 15: Webhook URL policy.** **Check:** your validator requires `https:`, resolves the hostname, rejects loopback, private (10/8, 172.16/12, 192.168/16), and link-local (169.254/16) addresses, and re-checks at delivery time (DNS can change after registration).

## Compared With The .NET Twin

The twin ([elirc/newcodex3-30-headless-cms-net](https://github.com/elirc/newcodex3-30-headless-cms-net)) is one `Program.cs` with in-memory data. Read from source; not run.

| Concern | This TypeScript app | .NET twin |
| --- | --- | --- |
| Tenancy | Spaces with members | None; one global set of content types |
| Field types | text, number, boolean, assetUrl, with some constraints | Text, Number, Boolean, Markdown, Date; only `Required` is checked |
| Draft/publish | Edit sets `DRAFT`; publish re-validates | Publish bumps `Version`; no edit endpoint |
| API key format | `cms_` + 32 random bytes base64url, prefix column, SHA-256 | `cms_live_` + 16 random bytes hex, SHA-256; seed key `cms_live_demo` is in source |
| Key transport | `Authorization: Bearer` header | `apiKey` query-string parameter (ends up in logs and referrers) |
| Scopes | Stored, not enforced | `content:read` enforced at lookup |
| Version routing | Only `v1`, otherwise 404 | `v{version:int}`: any integer is accepted and served the same data |
| Rate limit | Redis fixed window, 120/min, 409 | In-memory sliding log, 60/min, 429 |
| Webhooks | Outbox rows, HMAC, backoff, manual delivery trigger | Delivery objects computed in the publish response; not stored, signed, or sent |

## Interview Prep From This Code

- **"Design API keys for a developer platform."** Concept 2's table, then the gaps: scopes, revocation, usage writes.
- **"How do you version a public API?"** Path version, explicit rejection of unknown versions, and a projection that is the contract (Concept 3).
- **"What makes a webhook system trustworthy?"** Sign the exact bytes, include a timestamp and delivery id, bounded retries with jitter, at-least-once semantics documented for receivers (Concept 4). Finding 4 is a great concrete story.
- **"Review this endpoint that creates API keys."** Finding 1: authorization by relationship, not just authentication.
- **"How do you let editors change live content safely?"** Published snapshots (Concept 5).

## Verification Notes

Refined on 2026-10-06 against the code at this commit; line references were read from source. Findings 4 and 8 and Exercises 4 to 9 were reproduced by running ported `validateEntryData`, `signWebhookPayload`, the key format, the backoff formula, and the header parsing with `node --test` on Node 22: 8 tests, all passing. Level 1 greps were run. Nothing was installed; Postgres, Redis, Prisma, and outbound HTTP were not run, so status codes come from reading the shared `errorHandler` and the route code.
