\# Architecture — Tomato Live



\## System Diagram



Client / Test Runner (test.js)

&#x20;       │

&#x20;       ▼ (HTTPS + Auth / Webhook HMAC)

Railway Deployment (https://tomato-live-production-ab5f5450.up.railway.app)

&#x20;       │

&#x20;       ├──► server.js (HTTP routing, health, auth/webhook middleware)

&#x20;       ├──► core.js (domain logic \& validation)

&#x20;       ├──► dispatch.js / support.js (workflows \& tool execution)

&#x20;       └──► Redis (REDIS\_URL — state / caching / rate-limit backing)



\## Core Components

\- Transport \& Entry (server.js): Handles incoming requests, JWT/auth checks, webhook signature verification, and error responses.

\- Domain \& Orchestration (core.js, dispatch.js, support.js): Implements required tools, state transitions, and idempotent handling.

\- Verification (test.js): Runs end-to-end checks against BASE\_URL using environment configuration.



\## Data Model (Conceptual)

\- Session / Request Context: requestId, actorId, status, createdAt, updatedAt

\- Auth / Webhook Event: eventId, signatureValid, payloadHash, processedAt

\- State / Cache Entry (Redis): keyed TTL records for transient coordination and deduplication



\## Key Trade-Offs

\- Managed PaaS (Railway) vs. Self-Hosted VM: Faster deployment and TLS/logs out of the box; less low-level OS/network control.

\- Env-Driven Config vs. Hardcoded Defaults: Prevents secret leaks and simplifies staging/prod switching, though missing env vars fail fast at startup.

\- Lean State Layer vs. Heavy Relational Schema: Keeps latency low for evaluation runs, while complex reporting would later warrant a SQL store.

\-

