import { useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { InteractiveDemo } from "./components/InteractiveDemo";
import { StackCalculator } from "./components/StackCalculator";

const QUICKSTART_TABS = [
  {
    id: "script",
    label: "<script /t.js>",
    file: "index.html",
    code: `<!-- Zero bundler. Served directly from your Iris binary. -->
<script
  defer
  src="https://analytics.yourdomain.com/t.js"
  data-site="my-app"
  data-errors="true"
></script>

<!-- Declarative custom events with zero JS: -->
<button data-iris-event="signup_clicked" data-iris-prop-plan="pro">
  Start free
</button>`,
  },
  {
    id: "sdk",
    label: "TypeScript SDK",
    file: "analytics.ts",
    code: `import { Iris } from "iris-analytics";

export const iris = new Iris({
  host: "https://analytics.yourdomain.com",
  siteId: "my-app",
  autocapture: { pageviews: true, webvitals: true, errors: true, rageClicks: true },
  batching: { maxSize: 10, flushInterval: 5000 },
});

iris.start();
iris.track("checkout_completed", { plan: "pro", billing: "annual" });

await iris.loadFlags();
if (iris.isFeatureEnabled("new-pricing")) {
  // Deterministic rollout evaluated in 946 ns
}`,
  },
  {
    id: "docker",
    label: "Docker (1 command)",
    file: "terminal",
    code: `# 1. Try Iris locally in 3 seconds with realistic seeded data:
docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo

# 2. Production self-host (auto-generates admin token & prints 1-click setup URL):
docker run -d --name iris -p 8080:8080 -v iris-data:/app/data \\
  ghcr.io/vatsalp117/iris:latest

# Or deploy on Dokploy / Coolify / Portainer with deploy/dokploy-compose.yml
# Backup your entire analytics + flags + funnels database:
cp /var/lib/docker/volumes/iris-data/_data/iris.db ./iris-backup.db`,
  },
  {
    id: "mcp",
    label: "MCP (AI Editors)",
    file: "mcp.json",
    code: `{
  "mcpServers": {
    "iris": {
      "url": "https://analytics.yourdomain.com/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_IRIS_ADMIN_TOKEN"
      }
    }
  }
}
// 1-click Copy MCP JSON is built into Iris Dashboard → Settings.
// Works over HTTPS with any remote VPS/Dokploy deploy (no local binary).`,
  },
] as const;

export default function App() {
  return (
    <>
      <header className="nav">
        <div className="wrap nav-inner">
          <Link to="/" className="nav-brand">
            <span className="iris-mark" aria-hidden="true">
              <span /><span /><span /><span /><span /><span />
            </span>
            <span>Iris Analytics</span>
          </Link>

          <nav className="nav-links" aria-label="Primary">
            <a href="/#demo">Live Demo</a>
            <a href="/#calculator">Stack Cost</a>
            <a href="/#features">Product OS</a>
            <a href="/#compare">Compare</a>
            <Link to="/docs">Docs</Link>
          </nav>

          <div className="nav-actions">
            <a href="https://github.com/VatsalP117/iris" target="_blank" rel="noreferrer" className="btn btn-outline btn-sm">
              GitHub
            </a>
            <Link to="/docs#self-hosting" className="btn btn-primary btn-sm">
              Deploy Iris →
            </Link>
          </div>
        </div>
      </header>

      <main>
        <Outlet />
      </main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div>
            <strong>Iris Analytics</strong> · MIT Licensed · One 13 MB Go binary + SQLite WAL
          </div>
          <div style={{ display: "flex", gap: 18 }}>
            <Link to="/docs">Documentation</Link>
            <a href="/llms.txt">llms.txt</a>
            <a href="https://github.com/VatsalP117/iris" target="_blank" rel="noreferrer">GitHub</a>
          </div>
        </div>
      </footer>
    </>
  );
}

export function Home() {
  const [heroCopied, setHeroCopied] = useState(false);
  const [qsTab, setQsTab] = useState<string>("script");
  const [qsCopied, setQsCopied] = useState(false);

  const activeSnippet = QUICKSTART_TABS.find((t) => t.id === qsTab) ?? QUICKSTART_TABS[0];

  function copyHeroCmd() {
    navigator.clipboard?.writeText("docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo");
    setHeroCopied(true);
    setTimeout(() => setHeroCopied(false), 1800);
  }

  function copyQuickstart() {
    navigator.clipboard?.writeText(activeSnippet.code);
    setQsCopied(true);
    setTimeout(() => setQsCopied(false), 1800);
  }

  return (
    <>
      {/* HERO */}
      <section className="hero">
        <div className="wrap">
          <div className="eyebrow">Open-Source Product OS · 13 MB Go Binary · Zero ClickHouse</div>
          <h1>
            80% of PostHog.<br />
            <span className="hero-accent">One Go binary. One SQLite file.</span>
          </h1>
          <p className="hero-sub">
            Web analytics, bounce rate, custom event properties, multi-step funnels, real-user Core Web Vitals,
            sub-microsecond feature flags, error tracking, IrisQL, and a native MCP server — running happily on a
            <strong> $5 VPS</strong> and backing up with <code>cp</code>.
          </p>

          <div className="hero-cta-row">
            <a href="#demo" className="btn btn-violet">Play with live demo ↓</a>
            <Link to="/docs#self-hosting" className="btn btn-primary">Deploy in 60s →</Link>
            <button type="button" className="cmd-copy" onClick={copyHeroCmd}>
              <span style={{ color: "#8d82ff" }}>$</span>
              <span>docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo</span>
              <span className="pill pill-violet" style={{ padding: "2px 7px", fontSize: 11 }}>
                {heroCopied ? "Copied ✓" : "Copy"}
              </span>
            </button>
          </div>

          <div className="proof-bar">
            <div className="proof-cell">
              <strong>92,300 ev/s</strong>
              <span>Batched SQLite WAL ingest (Apple M4)</span>
            </div>
            <div className="proof-cell">
              <strong>946 ns</strong>
              <span>Feature flag eval from Go RAM cache</span>
            </div>
            <div className="proof-cell">
              <strong>13 MB</strong>
              <span>Single binary (dashboard + /t.js + MCP)</span>
            </div>
            <div className="proof-cell">
              <strong>0 rows</strong>
              <span>Oracle discrepancy in Reliability Lab</span>
            </div>
          </div>

          <InteractiveDemo />
        </div>
      </section>

      {/* STACK-COLLAPSE CALCULATOR */}
      <section id="calculator" className="section">
        <div className="wrap">
          <div className="eyebrow">01 / Skip the cluster tax</div>
          <h2>Self-hosting shouldn’t require a DevOps team.</h2>
          <p className="section-sub">
            Great analytics platforms got buried under ClickHouse, Kafka, Zookeeper, Redis, and 16 GB RAM minimums.
            Iris replaces the entire cluster with one binary and one WAL-mode SQLite file.
          </p>
          <StackCalculator />
        </div>
      </section>

      {/* PRODUCT OS CAPABILITIES */}
      <section id="features" className="section">
        <div className="wrap">
          <div className="eyebrow">02 / Everything shipped in the binary</div>
          <h2>Way more than a pageview counter.</h2>
          <p className="section-sub">
            Every feature below is actually built and tested in this repository — no vaporware mockups.
          </p>

          <div className="grid-4">
            {[
              { tag: "TRAFFIC", title: "Cross-Filtered Overview", desc: "Pageviews, visitors, sessions, bounce rate, avg duration, entry/exit pages, deploy markers, and hourly 24h charts." },
              { tag: "FUNNELS", title: "Multi-Step Funnels", desc: "Ordered conversion across pageviews and custom events with drop-off counts, median time-to-convert, and saved funnels." },
              { tag: "PROPERTIES", title: "JSON Property Breakdowns", desc: "Pass { plan: 'pro', source: 'hero' } on any custom event and inspect value distributions automatically via json_each." },
              { tag: "FLAGS", title: "Feature Flags (946 ns)", desc: "Deterministic SHA-256 percentage rollouts, path targeting, and allow/deny overrides evaluated from Go RAM." },
              { tag: "PERFORMANCE", title: "Real-User Core Web Vitals", desc: "p75 LCP, INP, and CLS with route-level severity scoring and 1-click AI coding-agent fix prompts." },
              { tag: "ERRORS", title: "Frontend Error Tracking", desc: "Catch uncaught exceptions, unhandled rejections, and rage clicks grouped by fingerprint with stack samples." },
              { tag: "IRISQL", title: "Read-Only SQL Explorer", desc: "Query your own SQLite events directly from the browser (PRAGMA query_only=ON, 2s timeout) and export CSV." },
              { tag: "AI-NATIVE", title: "Remote & Local MCP Server", desc: <>Connect Claude Code, Cursor, or Antigravity over HTTPS via <code>POST /mcp</code> (1-click copy in Settings) or local <code>iris-server mcp</code>.</> },
            ].map((item) => (
              <article key={item.title} className="card">
                <span className="pill pill-violet" style={{ fontSize: 11 }}>{item.tag}</span>
                <h3 style={{ margin: "12px 0 6px", fontSize: 17 }}>{item.title}</h3>
                <p style={{ margin: 0, fontSize: 14, color: "var(--muted)" }}>{item.desc}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* RELIABILITY LAB & ARCHITECTURE TRUTH */}
      <section className="section section-dark">
        <div className="wrap">
          <div className="eyebrow" style={{ color: "#9c93ff" }}>03 / Architecture you can verify</div>
          <h2>Raw facts stay true. Every dashboard view can be rebuilt.</h2>
          <p className="section-sub">
            Iris writes every incoming event into an append-only SQLite <code>events</code> table with idempotency keys.
            Sessions and daily rollups are rebuildable projections verified by our deterministic Go Reliability Lab.
          </p>

          <div className="grid-3">
            <div className="card-dark">
              <div className="mono" style={{ color: "#9c93ff", fontSize: 12 }}>DETERMINISTIC ORACLE</div>
              <h3 style={{ margin: "8px 0" }}>Numbers proved row-for-row</h3>
              <p style={{ margin: 0, fontSize: 14, color: "var(--dark-muted)" }}>
                <code>iris-lab</code> generates deterministic traffic manifests, injects restarts & disk-full faults, and reconciles every API aggregate against raw SQLite rows.
              </p>
            </div>
            <div className="card-dark">
              <div className="mono" style={{ color: "#4ade80", fontSize: 12 }}>HYBRID PROJECTIONS</div>
              <h3 style={{ margin: "8px 0" }}>Fast under live load</h3>
              <p style={{ margin: 0, fontSize: 14, color: "var(--dark-muted)" }}>
                Finalized days read from materialized rollups while unprojected tail events union cleanly — giving sub-millisecond reads without stale numbers.
              </p>
            </div>
            <div className="card-dark">
              <div className="mono" style={{ color: "#fbbf24", fontSize: 12 }}>ZERO LOCK-IN</div>
              <h3 style={{ margin: "8px 0" }}>Your data is one file</h3>
              <p style={{ margin: 0, fontSize: 14, color: "var(--dark-muted)" }}>
                No proprietary cloud export APIs. Copy <code>iris.db</code> to S3, R2, or your laptop, open it in any SQLite client, or replay projections with one command.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* HONEST COMPARISON + WHEN NOT TO USE IRIS */}
      <section id="compare" className="section">
        <div className="wrap">
          <div className="eyebrow">04 / Radical honesty</div>
          <h2>How Iris compares — and when NOT to use us.</h2>
          <p className="section-sub">
            We love PostHog, Plausible, and Umami. Here is the honest trade-off table so you pick the right tool in 10 seconds.
          </p>

          <div className="compare-wrap">
            <table className="compare-table">
              <thead>
                <tr>
                  <th>Dimension</th>
                  <th className="iris-col">Iris Analytics</th>
                  <th>PostHog (Self-Host)</th>
                  <th>Plausible (Self-Host)</th>
                  <th>GA4</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Self-host footprint</td>
                  <td className="iris-col">1 Go binary + SQLite (~40 MB RAM)</td>
                  <td>14+ containers (16+ GB RAM)</td>
                  <td>Elixir + ClickHouse + Postgres</td>
                  <td>SaaS only (Google cloud)</td>
                </tr>
                <tr>
                  <td>Funnels & Event Properties</td>
                  <td className="iris-col">Built in</td>
                  <td>Built in (very deep)</td>
                  <td>Basic funnels</td>
                  <td>Built in (complex)</td>
                </tr>
                <tr>
                  <td>Feature Flags & Error Tracking</td>
                  <td className="iris-col">Built in (946 ns flags)</td>
                  <td>Built in (+ session replay)</td>
                  <td>No</td>
                  <td>No</td>
                </tr>
                <tr>
                  <td>Core Web Vitals (LCP/INP/CLS)</td>
                  <td className="iris-col">Built in + AI Fix Prompts</td>
                  <td>Web Vitals plugin</td>
                  <td>No</td>
                  <td>Manual setup</td>
                </tr>
                <tr>
                  <td>SQL Explorer + Native MCP</td>
                  <td className="iris-col">IrisQL + <code>iris-server mcp</code></td>
                  <td>HogQL + MCP</td>
                  <td>No</td>
                  <td>BigQuery export</td>
                </tr>
                <tr>
                  <td>Backup & Migration</td>
                  <td className="iris-col"><code>cp iris.db backup.db</code></td>
                  <td>ClickHouse + PG ops</td>
                  <td>ClickHouse + PG ops</td>
                  <td>Locked to Google</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="card" style={{ marginTop: 22, borderLeft: "4px solid var(--amber)", background: "var(--surface)" }}>
            <div className="mono" style={{ fontSize: 12, fontWeight: 700, color: "var(--amber)", marginBottom: 6 }}>
              WHEN NOT TO USE IRIS YET
            </div>
            <p style={{ margin: 0, fontSize: 14.5, color: "var(--muted)" }}>
              Don’t pick Iris if you ingest <strong>50M+ events/day</strong>, need enterprise SSO/RBAC/HIPAA BAAs today, or require full DOM video session replay — go use <strong>PostHog Cloud</strong>, they’re awesome at that scale.
              Pick Iris if you want <strong>80% of that product-engineering superpower</strong> in a single binary you can deploy in 60 seconds, understand in an afternoon, and run on a $5 VPS forever.
            </p>
          </div>
        </div>
      </section>

      {/* DEVELOPER QUICKSTART */}
      <section id="developers" className="section">
        <div className="wrap">
          <div className="eyebrow">05 / Zero-friction DX</div>
          <h2>Drop in one script tag, npm package, or MCP config.</h2>
          <p className="section-sub">
            Every snippet below is tested against the live v3 backend. No broken defaults. HTTP <code>202 Accepted</code>.
          </p>

          <div className="demo-tabs" style={{ marginBottom: 14 }}>
            {QUICKSTART_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`demo-tab ${qsTab === t.id ? "active" : ""}`}
                onClick={() => { setQsTab(t.id); setQsCopied(false); }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="code-box">
            <div className="code-head">
              <span>{activeSnippet.file} · POST /api/event → 202 Accepted</span>
              <button type="button" className="btn btn-violet btn-sm" onClick={copyQuickstart}>
                {qsCopied ? "Copied ✓" : "Copy full snippet"}
              </button>
            </div>
            <pre>{activeSnippet.code}</pre>
          </div>

          <div style={{ marginTop: 28, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link to="/docs" className="btn btn-primary">Read full documentation →</Link>
            <a href="https://github.com/VatsalP117/iris" target="_blank" rel="noreferrer" className="btn btn-outline">
              Star on GitHub
            </a>
          </div>
        </div>
      </section>
    </>
  );
}
