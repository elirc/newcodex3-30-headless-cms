# 30. Headless CMS with Public API

A mini-capstone where the users are other developers: space members define content types as JSON schemas, create and publish entries validated against those schemas, mint hashed API keys, and register webhooks; external apps read published entries through a versioned public REST API with per-key Redis rate limiting, and publish events are delivered to webhooks with HMAC signatures and exponential backoff.

## What is actually in the code

- **Dynamic content types**: a zod discriminated union of `text`, `number`, `boolean`, and `assetUrl` fields, plus a hand-written entry validator: [content-types/schema.ts](server/src/content-types/schema.ts).
- **Entries with a draft/publish lifecycle** and a version counter, scoped to space members: [entries/service.ts](server/src/entries/service.ts).
- **API keys**: `cms_` + 32 random bytes, stored as SHA-256 with a 12-character lookup prefix, shown in plaintext once: [api-keys/service.ts](server/src/api-keys/service.ts).
- **Public API** at `/public/v1/spaces/:spaceSlug/entries/:contentTypeApiId`, Bearer-key authenticated, 120 requests per key per minute in Redis: [public-api/](server/src/public-api).
- **Webhooks**: delivery rows written on publish (an outbox), a delivery function that signs, posts, and reschedules failures with backoff from 2 minutes up to 1 hour: [webhooks/service.ts](server/src/webhooks/service.ts).
- **Admin UI mock** with a hard-coded Article schema and a Publish button that only flips local state: [client/src/App.tsx](client/src/App.tsx).

## Before you run anything

This repo is a standalone copy of `apps/30-headless-cms` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). Server files import `@learning/shared`, and both `tsconfig.json` files extend `../../../tsconfig.base.json`; those only resolve inside the monorepo. The server also needs PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`). There are no tests and no migrations. The seed prints a working API key to the console.

## Where to go next

[docs/upskill.md](docs/upskill.md) traces the admin, public-API, and webhook flows with line references, teaches meta-modeling, API-key design, API versioning, and webhook delivery from this code, lists 16 verified review findings (including cross-space API keys and webhooks, and a webhook signature that does not cover the body that is sent), and gives an exercise ladder whose Checks run with `grep` or `node --test`. The .NET twin is [elirc/newcodex3-30-headless-cms-net](https://github.com/elirc/newcodex3-30-headless-cms-net).
