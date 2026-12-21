# Iris Analytics

**80% of PostHog in a single 13 MB Go + SQLite binary.**

Self-hosted, privacy-first Product OS: web analytics, bounce rate & session duration, click-to-cross-filter, custom events with JSON property breakdowns, multi-step funnels, real-user Core Web Vitals, sub-microsecond feature flags, frontend error tracking, read-only SQL explorer (**IrisQL**), real-time SSE live stream, and a built-in **MCP server** (`iris-server mcp`) — running comfortably on a $5 VPS and backing up with `cp`.

> **Raw facts stay true. Every dashboard view can be rebuilt.**

## What's Inside the Single Binary

- **Go (`net/http`) + SQLite WAL Engine:** Serialized writer, concurrent read pool, in-memory site/domain/timezone & flag caches, hybrid projection fast-path, and deterministic Reliability Lab (`internal/reliability/`).
- **Embedded React Dashboard (`embed.FS`):** Editorial Light + Ink Dark theme, `Cmd+K` command palette, URL-synced deep links, zero external Google Fonts, 9 Product OS views.
- **Embedded Drop-In Tracker (`/t.js`) + npm SDK (`iris-analytics`):** SSR-safe TypeScript SDK with `autocapture` (pageviews, Core Web Vitals, JS errors, rage clicks), declarative `data-iris-event`, batch chunking (`<=50`), offline retry, and `iris.isFeatureEnabled()`.
- **Built-In MCP Server (`POST /mcp` & `iris-server mcp`):** Remote Streamable HTTP MCP over HTTPS (with 1-click copy in Dashboard Settings) plus local stdio mode, exposing 7 live tools (`iris_list_sites`, `iris_get_overview`, `iris_get_vitals`, `iris_query_funnel`, `iris_get_errors`, `iris_manage_flags`, `iris_run_sql`) for Claude Code, Cursor, and Antigravity.

## Quickstart (3 Seconds to Demo, 60 Seconds to Production)

### Try locally with realistic seeded data (`--demo`)

```bash
docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo
```

### Production self-host (auto-token + 1-click setup URL)

```bash
docker run -d --name iris -p 8080:8080 -v iris-data:/app/data ghcr.io/vatsalp117/iris:latest
docker logs iris
```

Iris automatically generates a persisted `IRIS_ADMIN_TOKEN` (`.iris_admin_token`), prints a clickable **1-Click Setup URL** (`http://localhost:8080/?setup_token=...`), and lets you register your first site inline with a live SSE event verifier (`Listening for first event…`).

Deploying on **Dokploy / Coolify / Portainer**? Paste [`deploy/dokploy-compose.yml`](deploy/dokploy-compose.yml).

Or register a site via API:

```bash
curl -X POST http://localhost:8080/api/sites \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_IRIS_ADMIN_TOKEN' \
  -d '{
    "site_id": "my-app",
    "name": "My App",
    "timezone": "UTC",
    "retention_days": 365,
    "domains": ["localhost", "example.com"]
  }'
```

### Add Tracking (Drop-In Script or npm SDK)

```html
<script defer src="http://localhost:8080/t.js" data-site="my-app" data-errors="true"></script>
```

Or via npm:

```ts
import { Iris } from "iris-analytics";

const iris = new Iris({
  host: "http://localhost:8080",
  siteId: "my-app",
  autocapture: { pageviews: true, webvitals: true, errors: true, rageClicks: true },
  batching: { maxSize: 10, flushInterval: 5000 },
});
iris.start();

iris.track("signup_clicked", { plan: "pro" });
await iris.loadFlags();
if (iris.isFeatureEnabled("new-pricing")) {
  // ...
}
```

## Connect MCP to Your Coding Agent

### Option A — Remote Streamable HTTP (Recommended for VPS / Dokploy)

Click **Copy MCP JSON** inside **Dashboard → Settings**, or paste:

```json
{
  "mcpServers": {
    "iris": {
      "url": "https://analytics.yourdomain.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_IRIS_ADMIN_TOKEN"
      }
    }
  }
}
```

### Option B — Local stdio (`iris-server mcp`)

```json
{
  "mcpServers": {
    "iris": {
      "command": "/path/to/iris-server",
      "args": ["mcp"],
      "env": { "DB_PATH": "/path/to/data/iris.db" }
    }
  }
}
```

## Verified Local Benchmarks (Apple M4)

- **Batched Ingestion (`BenchmarkInsertBatch50`):** `~92,300 events/sec` (`541 µs` per 50-event SQLite WAL batch)
- **Feature Flag Evaluation (`BenchmarkEvaluateFeatureFlags`):** `946 ns/op` (`< 1 µs` from RAM cache)
- **Single Binary Size:** `13 MB` (Go server + React dashboard + `/t.js` + MCP server)

## Project Docs

- Architecture & Engineering Handbook: [`docs/PROJECT_HANDBOOK.md`](docs/PROJECT_HANDBOOK.md)
- v2/v3 Data Architecture: [`docs/09_V2_DATA_ARCHITECTURE.md`](docs/09_V2_DATA_ARCHITECTURE.md)
- Releasing npm packages: [`docs/RELEASING.md`](docs/RELEASING.md)
