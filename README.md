# Iris Analytics

**The PostHog essentials in one small app you host yourself.**

Traffic, funnels, custom events, feature flags, error tracking, page speed, and SQL access in one install. Iris runs on a $5 server, keeps your data with you, and connects to AI editors such as Claude Code and Cursor.

## What's Inside the Single Binary

- **Go (`net/http`) + SQLite WAL Engine:** Serialized writer, concurrent read pool, in-memory site/domain/timezone & flag caches, hybrid projection fast-path.
- **Embedded React Dashboard (`embed.FS`):** Editorial Light + Ink Dark theme, `Cmd+K` command palette, URL-synced deep links, zero external Google Fonts, 9 views.
- **Embedded Drop-In Tracker (`/t.js`) + npm SDK (`iris-analytics`):** SSR-safe TypeScript SDK with `autocapture` (pageviews, Core Web Vitals, JS errors, rage clicks), declarative `data-iris-event`, batch chunking (`<=50`), offline retry, and `iris.isFeatureEnabled()`.
- **Built-In MCP Server (`POST /mcp` & `iris-server mcp`):** Remote Streamable HTTP MCP over HTTPS (with 1-click copy in Dashboard Settings) plus local stdio mode, exposing 7 live tools (`iris_list_sites`, `iris_get_overview`, `iris_get_vitals`, `iris_query_funnel`, `iris_get_errors`, `iris_manage_flags`, `iris_run_sql`) for Claude Code, Cursor, and Antigravity.

**[Try the live demo](https://demo.iris-analytics.site/)**, with sample data and no sign-up.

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

The dashboard is private. Open the setup link once to sign in, or paste the token. To let anyone view your reports, set `IRIS_PUBLIC_DASHBOARD=1`. Changes and SQL still need the token.

### Without Docker

Download the file for your system from [Releases](https://github.com/VatsalP117/iris/releases/latest), unpack it, and run `./iris-server`. For example, on a Linux server:

```bash
curl -L https://github.com/VatsalP117/iris/releases/latest/download/iris-server-linux-amd64.tar.gz | tar xz
./iris-server
```

### Back up your data

```bash
docker exec iris ./iris-server backup /app/data/backup.db
docker cp iris:/app/data/backup.db ./iris-backup.db
```

This is safe while Iris is running. Do not copy `iris.db` directly, because recent events may be missing from the copy. To restore, stop Iris, remove `iris.db`, `iris.db-wal`, and `iris.db-shm`, then put the backup in place as `iris.db`.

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
