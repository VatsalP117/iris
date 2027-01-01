import { useState } from "react";

function CodeBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code-box" style={{ margin: "14px 0" }}>
      <div className="code-head">
        <span>{title}</span>
        <button
          type="button"
          className="btn btn-violet btn-sm"
          onClick={() => {
            navigator.clipboard?.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

const AI_INSTALL_PROMPT = `Install Iris Analytics (self-hosted product analytics) in this project:
1. Install \`iris-analytics\` (npm) OR add \`<script defer src="https://YOUR_IRIS_HOST/t.js" data-site="YOUR_SITE_ID" data-errors="true"></script>\`.
2. If using React / Next.js App Router, create a client component that initializes \`new Iris({ host, siteId, autocapture: { pageviews: true, webvitals: true, errors: true }, batching: { maxSize: 10, flushInterval: 5000 } })\` and calls \`iris.start()\` inside \`useEffect\` (returning \`() => iris.stop()\`).
3. Use named export \`import { Iris } from "iris-analytics"\` (never default export).
4. Register the site via POST /api/sites with Authorization: Bearer $IRIS_ADMIN_TOKEN and include localhost in domains for dev.
5. Full agent guide: /llms.txt`;

export default function Docs() {
  const [aiCopied, setAiCopied] = useState(false);

  return (
    <div className="wrap docs-layout">
      <aside className="docs-sidebar" aria-label="Documentation sections">
        <div className="mono" style={{ fontSize: 11, color: "var(--muted)", padding: "0 10px 6px", fontWeight: 700 }}>
          IRIS DOCS
        </div>
        <a href="#self-hosting">1. Self-Hosting</a>
        <a href="#script-tag">2. Drop-in Script (/t.js)</a>
        <a href="#sdk">3. TypeScript SDK</a>
        <a href="#flags">4. Feature Flags</a>
        <a href="#funnels-sql">5. Funnels & IrisQL</a>
        <a href="#mcp">6. Native MCP Server</a>
        <a href="#api">7. HTTP API Reference</a>
        <a href="#privacy">8. Privacy</a>
      </aside>

      <article className="docs-content">
        <div style={{ marginBottom: 32 }}>
          <div className="eyebrow">Documentation</div>
          <h1 style={{ fontSize: "clamp(32px, 4vw, 48px)", letterSpacing: "-0.04em", margin: "8px 0 12px" }}>
            Build with Iris.
          </h1>
          <p style={{ color: "var(--muted)", margin: "0 0 18px" }}>
            Run Iris on your server, add it to your site, and connect your AI editor.
          </p>
          <button
            type="button"
            className="btn btn-violet btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(AI_INSTALL_PROMPT);
              setAiCopied(true);
              setTimeout(() => setAiCopied(false), 2000);
            }}
          >
            {aiCopied ? "Copied AI Setup Prompt ✓" : "Copy Setup Prompt for Cursor / Claude / Antigravity"}
          </button>
        </div>

        <section id="self-hosting">
          <h2>1. Self-Hosting (Zero Config, One Command)</h2>
          <p>Test-drive Iris locally in 3 seconds with realistic seeded traffic, funnels, vitals, errors, and feature flags:</p>
          <CodeBlock
            title="3-Second Seeded Demo"
            code={`docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo`}
          />
          <p>
            Ready for production? Run one container — Iris automatically generates a secure <code>IRIS_ADMIN_TOKEN</code> (persisted in <code>/app/data/.iris_admin_token</code>) and prints a clickable <strong>1-Click Setup URL</strong> (<code>/?setup_token=...</code>) that unlocks your dashboard and guides you through registering your first site with live event verification:
          </p>
          <CodeBlock
            title="Production (Single Container)"
            code={`docker run -d --name iris \\
  -p 8080:8080 \\
  -v iris-data:/app/data \\
  ghcr.io/vatsalp117/iris:latest

# View your auto-generated 1-Click Setup URL:
docker logs iris`}
          />
          <p>
            Your dashboard is private. Open the setup link once to sign in. To let anyone view your reports, set <code>IRIS_PUBLIC_DASHBOARD=1</code>.
          </p>
          <p>
            Deploying on <strong>Dokploy</strong>, <strong>Coolify</strong>, or <strong>Portainer</strong>? Paste <code>deploy/dokploy-compose.yml</code> from the repo. You can also register sites programmatically via the API:
          </p>
          <CodeBlock
            title="Optional: Register via API (POST /api/sites)"
            code={`curl -X POST http://localhost:8080/api/sites \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer YOUR_IRIS_ADMIN_TOKEN' \\
  -d '{
    "site_id": "my-app",
    "name": "My App",
    "timezone": "UTC",
    "retention_days": 365,
    "domains": ["localhost", "example.com"]
  }'`}
          />
          <h3>Without Docker</h3>
          <p>
            Download Iris for Linux or macOS from <a href="https://github.com/VatsalP117/iris/releases/latest">GitHub Releases</a>, unpack it, and run <code>./iris-server</code>.
          </p>
          <h3>Back up your data</h3>
          <CodeBlock
            title="Safe while Iris is running"
            code={`docker exec iris ./iris-server backup /app/data/backup.db
docker cp iris:/app/data/backup.db ./iris-backup.db`}
          />
          <p>
            Do not copy <code>iris.db</code> directly, because recent events may be missing from the copy.
          </p>
        </section>

        <section id="script-tag">
          <h2>2. Drop-In Script Tag (Zero Bundler)</h2>
          <p>Your Iris binary embeds and serves <code>/t.js</code> directly — works on static HTML, Astro, Rails, Django, Ghost, or Webflow:</p>
          <CodeBlock
            title="index.html"
            code={`<script
  defer
  src="https://analytics.yourdomain.com/t.js"
  data-site="my-app"
  data-errors="true"
  data-rage-clicks="true"
></script>

<!-- Track custom events declaratively with zero JavaScript: -->
<button data-iris-event="pricing_cta" data-iris-prop-tier="pro">
  Get Pro
</button>`}
          />
        </section>

        <section id="sdk">
          <h2>3. TypeScript / React / Next.js SDK</h2>
          <p>SSR-safe out of the box, defaults to <code>autocapture: &#123; pageviews: true &#125;</code>, automatically chunks bursts to <code>&lt;= 50</code> events, and retries offline events on reconnect.</p>
          <CodeBlock
            title="Install & Initialize"
            code={`npm install iris-analytics

import { Iris } from "iris-analytics";

export const iris = new Iris({
  host: "https://analytics.yourdomain.com",
  siteId: "my-app",
  autocapture: { pageviews: true, webvitals: true, errors: true, rageClicks: true },
  batching: { maxSize: 10, flushInterval: 5000, flushOnLeave: true },
  respectDNT: false,
  ignoreBots: true,
});

// Inside useEffect on client:
iris.start();

// Track custom events with arbitrary JSON properties:
iris.track("checkout_completed", { plan: "enterprise", billing: "annual" });`}
          />
        </section>

        <section id="flags">
          <h2>4. Feature Flags</h2>
          <p>Create flags in the dashboard or via <code>POST /api/flags</code>. Each visitor always gets the same result for a given rollout percentage:</p>
          <CodeBlock
            title="Evaluate in browser"
            code={`await iris.loadFlags();

if (iris.isFeatureEnabled("new-checkout")) {
  renderNewCheckout();
}`}
          />
        </section>

        <section id="funnels-sql">
          <h2>5. Multi-Step Funnels & IrisQL</h2>
          <p>Run ordered conversion funnels across pageviews and custom events via <code>POST /api/funnels/query</code>, or explore raw SQLite tables safely inside the <strong>IrisQL</strong> tab (<code>PRAGMA query_only = ON</code>, 2-second timeout, 500-row cap).</p>
          <CodeBlock
            title="POST /api/funnels/query"
            code={`{
  "site_id": "my-app",
  "from": "2026-08-01",
  "to": "2026-08-31",
  "window_minutes": 30,
  "steps": [
    { "type": "pageview", "match": "/", "label": "Home" },
    { "type": "pageview", "match": "/pricing", "label": "Pricing" },
    { "type": "event", "match": "signup_clicked", "label": "Signup" }
  ]
}`}
          />
        </section>

        <section id="mcp">
          <h2>6. Built-In MCP Server (Remote HTTP &amp; Local stdio)</h2>
          <p>
            Connect Claude Code, Cursor, or Antigravity directly to your live Iris instance over HTTPS using Streamable HTTP MCP (<code>POST /mcp</code>) — no local binary or SQLite file path required. Open <strong>Settings</strong> in the Iris dashboard for a pre-filled 1-click copy button:
          </p>
          <CodeBlock
            title="Option A — Remote Streamable HTTP (Recommended for VPS / Dokploy)"
            code={`{
  "mcpServers": {
    "iris": {
      "url": "https://analytics.yourdomain.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_IRIS_ADMIN_TOKEN"
      }
    }
  }
}`}
          />
          <p>Running Iris locally on the same machine? You can also connect via zero-network stdio:</p>
          <CodeBlock
            title="Option B — Local stdio (iris-server mcp)"
            code={`{
  "mcpServers": {
    "iris": {
      "command": "/path/to/iris-server",
      "args": ["mcp"],
      "env": { "DB_PATH": "/path/to/data/iris.db" }
    }
  }
}`}
          />
        </section>

        <section id="api">
          <h2>7. HTTP API Reference</h2>
          <CodeBlock
            title="Endpoints"
            code={`POST /api/event                      # Single event ingest (202 Accepted)
POST /api/events                     # Batch ingest, max 50 (202 Accepted)
GET  /t.js                           # Embedded zero-bundler tracker script

GET  /api/overview                   # Combined overview BFF (stats, series, pages, refs, devices)
GET  /api/live                       # Real-time SSE stream (active visitors + live events)
GET  /api/sites | POST | DELETE      # Site registry (all dashboard routes need Bearer $IRIS_ADMIN_TOKEN)
GET  /api/sites/summary              # Multi-site rollups, 7d sparklines & real vitals health

GET  /api/custom-events              # Custom event counts, conversion & period change
GET  /api/custom-events/properties   # JSON property key/value breakdowns via json_each
POST /api/funnels/query              # Ad-hoc multi-step conversion funnel
GET|POST|DELETE /api/funnels         # Saved funnels

GET|POST|DELETE /api/flags           # Feature flag CRUD
GET  /api/flags/evaluate             # Evaluate flags for a visitor
GET|POST|DELETE /api/annotations     # Deploy / release markers
GET  /api/errors                     # Grouped frontend $exception reports
POST /api/sql                        # Read-only IrisQL query runner
GET|POST /mcp                        # Streamable HTTP MCP endpoint (Bearer token)
GET  /api/vitals | /distribution | /pages | /score
GET  /api/status | /healthz          # Database & projection lag health`}
          />
        </section>

        <section id="privacy">
          <h2>8. Privacy</h2>
          <p>
            Iris runs entirely on your infrastructure, never stores IP addresses or raw User-Agents, strips URL query strings and fragments before storage, and sets zero cookies.
          </p>
          <p style={{ color: "var(--muted)" }}>
            <strong>Important note on compliance:</strong> By default, the browser SDK stores a site-scoped, daily-rotating anonymous ID (<code>iris_vid</code>) and 30-minute session ID (<code>iris_sid</code>) in <code>localStorage</code>. Depending on your jurisdiction (e.g. strict EU ePrivacy interpretations), local browser storage and custom event properties may still have compliance obligations. Avoid sending emails, names, or secrets inside custom event properties, and review your local privacy requirements.
          </p>
        </section>
      </article>
    </div>
  );
}
