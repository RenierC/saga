# Convex for data, server logic and deployment

Saga's data and server logic live in Convex, not in an HTTP server over SQL. Queries are reactive (the UI subscribes and Convex pushes changes), every user change is one transactional mutation, outside I/O (providers) is confined to actions, and file storage, scheduling and the schema come with it, all in TypeScript end to end. The point is unifying concerns: one product for database, functions, storage and deployment instead of a stack of services, so the code, CI and hosting stay in one place. Until hosting, every library runs on a self-hosted local Convex backend with no cloud account or credentials; when hosted, the real library and the public demo are planned as separate Convex deployments under separate accounts.

## Considered Options

- **Hono + SQLite** (the first version of Saga): simple locally, but keeping every view consistent after a change took hand-written endpoints and refreshes, and the code had grown intent, receipt and job tables (26 tables in all) around it. Hosting it would also have spread it over several products (a worker runtime, durable storage, a bucket for covers), each with its own deployment.

## Consequences

Lock-in is real: schema, queries and mutations are Convex functions. The local backend runs on a patched, pinned Convex release, so upgrades are deliberate.
