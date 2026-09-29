# Headless CMS Upskill Lab

This mini-capstone turns the CMS into a training lab for meta-modeling, developer-facing APIs, dynamic validation, API key auth, public versioning, rate limits, and outbound webhooks.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/headless-cms-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/headless-cms-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/headless-cms-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - spaces, content types, entries, API keys, webhooks.
2. [content-types/schema.ts](../server/src/content-types/schema.ts) - schema that defines schemas.
3. [entries/service.ts](../server/src/entries/service.ts) - validate, CRUD, publish/unpublish.
4. [api-keys/service.ts](../server/src/api-keys/service.ts) - key generation and hashing.
5. [public-api/routes.ts](../server/src/public-api/routes.ts) - versioned public API.
6. [public-api/rateLimit.ts](../server/src/public-api/rateLimit.ts) - per-key limits.
7. [webhooks/service.ts](../server/src/webhooks/service.ts) - retry/backoff delivery.

## Key Flows

### Flow: Define Content Type

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Parse schema | Domain | [content-types/schema.ts](../server/src/content-types/schema.ts) | Validates field definitions | Schema drift |
| Member check | Service | [content-types/service.ts](../server/src/content-types/service.ts) | Only space member can define | Tenant leak |
| Persist | DB | [schema.prisma](../server/prisma/schema.prisma) | Stores schema JSON | Migration/version strategy needed |

### Flow: Publish Entry

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate data | Service | [entries/service.ts](../server/src/entries/service.ts) | Validates against content type schema | Bad public data |
| Publish | Service | [entries/service.ts](../server/src/entries/service.ts) | Sets status/publishedAt | Audit/versioning limited |
| Webhook | Service | [webhooks/service.ts](../server/src/webhooks/service.ts) | Enqueues deliveries | Retry/backoff complexity |

### Flow: Public API Request

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| API key | Auth | [api-keys/service.ts](../server/src/api-keys/service.ts) | Hash verifies key | Raw key cannot be recovered |
| Rate limit | Redis | [public-api/rateLimit.ts](../server/src/public-api/rateLimit.ts) | Fixed-window per key | Burst limits |
| Versioned response | Public API | [public-api/service.ts](../server/src/public-api/service.ts) | Returns published entries only | Contract stability |

## Stack Mastery

**Meta-modeling:** [content-types/schema.ts](../server/src/content-types/schema.ts) is the capstone concept: users define schemas, then entries validate against those schemas.

**API key hashing:** [api-keys/service.ts](../server/src/api-keys/service.ts) stores hashes and short prefixes, not raw keys.

**API versioning:** [public-api/routes.ts](../server/src/public-api/routes.ts) reserves `/v1`. Senior answer includes deprecation policy and response compatibility.

**Webhooks:** [webhooks/service.ts](../server/src/webhooks/service.ts) signs payloads and retries with backoff.

## Pattern Cards

### Pattern: Schema Defines Data Contract

**Problem:** CMS users need dynamic fields.
**Real example:** [content-types/schema.ts](../server/src/content-types/schema.ts).
**Failure modes:** validating only in UI, changing schema without migration.

### Pattern: Hashed API Key

**Problem:** API keys are credentials.
**Real example:** [api-keys/service.ts](../server/src/api-keys/service.ts).
**Failure modes:** storing raw keys, no revocation, no scopes.

### Pattern: Publish Webhook Outbox

**Problem:** Developer integrations need reliable publish events.
**Real example:** [webhooks/service.ts](../server/src/webhooks/service.ts).
**Failure modes:** synchronous webhook calls blocking publish.

## Code Reading Gym

Annotation drills:

1. Annotate [content-types/schema.ts](../server/src/content-types/schema.ts): field validation and entry validation.
2. Annotate [entries/service.ts](../server/src/entries/service.ts): publish flow and webhook enqueue.
3. Annotate [api-keys/service.ts](../server/src/api-keys/service.ts): raw key lifecycle.
4. Annotate [webhooks/service.ts](../server/src/webhooks/service.ts): signature and retry delay.
5. Annotate [public-api/routes.ts](../server/src/public-api/routes.ts): public auth/rate/version boundary.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
if (req.query.apiKey === db.apiKey) return entries;
```

Better shape: hash keys through [api-keys/service.ts](../server/src/api-keys/service.ts), rate limit through [rateLimit.ts](../server/src/public-api/rateLimit.ts), and return versioned public entries only.

## Quality Engineering

Testing recipes:

- Duplicate field ids are rejected.
- Required entry field missing rejects.
- API key raw value is returned only at creation.
- Revoked API key cannot access public API.
- Public API returns only published entries.
- Publish enqueues webhook delivery.
- Failed webhook schedules exponential backoff.

Debug scenarios:

1. Entry missing in public API: inspect status and content type apiId.
2. API key works for wrong space: inspect space slug check.
3. Webhook retries too quickly: inspect backoff calculation.
4. Schema change breaks entries: inspect schema version strategy.

Security checklist:

- Hash API keys and show raw key once.
- Scope API keys and enforce scopes before production.
- Rate-limit public API by key.
- Sign webhooks.
- Never return draft entries publicly.
- Validate entry data server-side.

## Contribution Practice

Good first tickets:

1. Enforce API key scopes.
2. Add entry list endpoint for admin UI.
3. Add webhook delivery log UI.
4. Add date field type.
5. Add API docs page generated from content types.

Mid-level tickets:

1. Add entry version history.
2. Add schema migrations for content type changes.
3. Add webhook dead-letter state.
4. Add cursor pagination to public API.

Senior projects:

1. Design public API versioning and deprecation policy.
2. Design multi-tenant authorization and billing limits.
3. Design SDK generation from content type schemas.
4. Design webhook reliability at scale.

## Interview Prep From This App

System design: Design Contentful-lite. Junior: content types and entries. Mid-level: validation, publish, API keys. Senior: developer experience, versioning, webhooks, rate limits, multi-tenancy, migrations.

Code review: Block public API code that returns drafts or compares raw API keys.

Behavioral: Use webhook retry design as an example of building reliable integrations for other developers.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Scopes stored but not enforced | [public-api/routes.ts](../server/src/public-api/routes.ts) | Overbroad access | High | Scope middleware |
| Entry version history limited | [schema.prisma](../server/prisma/schema.prisma) | Weak audit | Medium | EntryRevision table |
| Fixed-window rate limit bursts | [rateLimit.ts](../server/src/public-api/rateLimit.ts) | API abuse | Medium | Sliding window/token bucket |
| Webhook no max attempts | [webhooks/service.ts](../server/src/webhooks/service.ts) | Endless retries | Medium | Max attempts + dead-letter |

## Verification Notes

Created on 2026-07-04. Commands were limited to filesystem writes/reads; no Redis, webhooks, builds, DB, or tests were run.
