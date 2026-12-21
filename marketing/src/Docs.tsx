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

const AI_INSTALL_PROMPT = `Install Iris Analytics (self-hosted single-binary Product OS) in this project:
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
          IRIS v3 DOCS
        </div>
        <a href="#self-hosting">1. Self-Hosting</a>
        <a href="#script-tag">2. Drop-in Script (/t.js)</a>
        <a href="#sdk">3. TypeScript SDK</a>
        <a href="#flags">4. Feature Flags</a>
        <a href="#funnels-sql">5. Funnels & IrisQL</a>
        <a href="#mcp">6. Native MCP Server</a>
        <a href="#api">7. HTTP API Reference</a>
        <a href="#privacy">8. Honest Privacy Model</a>
      </aside>

      <article className="docs-content">
        <div style={{ marginBottom: 32 }}>
          <div className="eyebrow">Documentation · v3 Product OS</div>
          <h1 style={{ fontSize: "clamp(32px, 4vw, 48px)", letterSpacing: "-0.04em", margin: "8px 0 12px" }}>
            Build with Iris.
          </h1>
          <p style={{ color: "var(--muted)", margin: "0 0 18px" }}>
            One 13 MB Go binary. One SQLite WAL database. Embedded React dashboard, <code>/t.js</code> tracker, and MCP server.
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
          <h2>1. Self-Hosting (One Container or Single Binary)</h2>
          <p>Start the Iris server + embedded dashboard + embedded <code>/t.js</code> script in one command:</p>
          <CodeBlock
            title="Terminal"
            code={`IRIS_ADMIN_TOKEN='replace-with-a-long-random-token' docker compose up -d`}
          />
          <p>Register your first site (required before ingestion; unregistered sites return <code>404</code>, unknown hostnames return <code>403</code>):</p>
          <CodeBlock
            title="POST /api/sites"
            code={`curl -X POST http://localhost:8081/api/sites \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer replace-with-a-long-random-token' \\
  -d '{
    "site_id": "my-app",
    "name": "My App",
    "timezone": "UTC",
    "retention_days": 365,
    "domains": ["localhost", "example.com"]
  }'`}
          />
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
          <h2>4. Sub-Microsecond Feature Flags</h2>
          <p>Create flags in the dashboard or via <code>POST /api/flags</code>. Evaluated from an in-memory Go cache (~946 ns/op) with deterministic SHA-256 rollout bucketing:</p>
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
          <h2>6. Built-In MCP Server (<code>iris-server mcp</code>)</h2>
          <p>Point Claude Code, Cursor, or Antigravity straight at your Iris binary to inspect live traffic, funnels, Core Web Vitals, errors, feature flags, and SQL from your editor:</p>
          <CodeBlock
            title="MCP Client Configuration"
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
            title="Core & v3 Product OS Endpoints"
            code={`POST /api/event                      # Single event ingest (202 Accepted)
POST /api/events                     # Batch ingest, max 50 (202 Accepted)
GET  /t.js                           # Embedded zero-bundler tracker script

GET  /api/overview                   # Combined BFF (stats, bounce, duration, series, pages, entry/exit, refs, devices, annotations)
GET  /api/live                       # Real-time SSE stream (active visitors + live events)
GET  /api/sites | POST | DELETE      # Site registry (POST/DELETE require Authorization: Bearer $IRIS_ADMIN_TOKEN)
GET  /api/sites/summary              # Multi-site rollups with 7d sparklines & real vitals health

GET  /api/custom-events              # Custom event counts, conversion & period change
GET  /api/custom-events/properties   # JSON property key/value breakdowns via json_each
POST /api/funnels/query              # Ad-hoc multi-step conversion funnel
GET|POST|DELETE /api/funnels         # Saved funnels

GET|POST|DELETE /api/flags           # Feature flag CRUD
GET  /api/flags/evaluate             # Deterministic flag evaluation (<1µs cached)
GET|POST|DELETE /api/annotations     # Deploy / release markers
GET  /api/errors                     # Grouped frontend $exception reports
POST /api/sql                        # Read-only IrisQL query runner
GET  /api/vitals | /distribution | /pages | /score
GET  /api/status | /healthz          # Database & projection lag health`}
          />
        </section>

        <section id="privacy">
          <h2>8. Honest Privacy Model</h2>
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
