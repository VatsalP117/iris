import { useState } from "react";
import { Link, Outlet } from "react-router-dom";
import { InteractiveDemo } from "./components/InteractiveDemo";

const QUICKSTART_TABS = [
  {
    id: "docker",
    label: "1. Run Iris",
    file: "terminal",
    code: `# Try it with sample data, then open http://localhost:8080
docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo

# Ready to use it for real? Run this, then open the setup link in the logs
docker run -d --name iris -p 8080:8080 -v iris-data:/app/data \\
  ghcr.io/vatsalp117/iris:latest
docker logs iris`,
  },
  {
    id: "script",
    label: "2. Add the script",
    file: "index.html",
    code: `<!-- Paste this into your site. -->
<script
  defer
  src="https://analytics.yourdomain.com/t.js"
  data-site="my-app"
  data-errors="true"
></script>

<!-- Track a button click without writing JavaScript: -->
<button data-iris-event="signup_clicked" data-iris-prop-plan="pro">
  Start free
</button>`,
  },
  {
    id: "sdk",
    label: "Or use the npm package",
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
  // Show the new pricing page
}`,
  },
  {
    id: "mcp",
    label: "Connect your AI editor",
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
// Iris fills this in for you under Dashboard → Settings.`,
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
            <a href="https://demo.iris-analytics.site/">Demo</a>
            <a href="/#features">Features</a>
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
            <strong>Iris Analytics</strong> · Free and open source (MIT)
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
  const [qsTab, setQsTab] = useState<string>("docker");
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
          <div className="eyebrow">Open source · Self-hosted · Free</div>
          <h1>
            The PostHog essentials.<br />
            <span className="hero-accent">In one small app you own.</span>
          </h1>
          <p className="hero-sub">
            See your traffic, where people drop off, what breaks, and which pages are slow. Roll out new features
            safely, too. Iris runs on a <strong>$5 server</strong>, and your data stays with you.
          </p>

          <div className="hero-cta-row">
            <a href="https://demo.iris-analytics.site/" className="btn btn-violet">Try the live demo →</a>
            <Link to="/docs#self-hosting" className="btn btn-primary">Install Iris →</Link>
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
              <strong>1 command</strong>
              <span>to install</span>
            </div>
            <div className="proof-cell">
              <strong>$5 a month</strong>
              <span>is enough server to start</span>
            </div>
            <div className="proof-cell">
              <strong>No cookies</strong>
              <span>and no IP addresses stored</span>
            </div>
            <div className="proof-cell">
              <strong>Free</strong>
              <span>and open source, MIT licensed</span>
            </div>
          </div>

          <InteractiveDemo />
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="section">
        <div className="wrap">
          <div className="eyebrow">Features</div>
          <h2>Everything you need to understand your product.</h2>
          <p className="section-sub">
            One install gives you all of it. No plugins, add-ons, or paid tiers.
          </p>

          <div className="grid-4">
            {[
              { tag: "TRAFFIC", title: "Web analytics", desc: "See visitors, top pages, referrers, and bounce rate. Click anything to filter by it." },
              { tag: "FUNNELS", title: "Funnels", desc: "See how many people go from landing page to signup, and where the rest leave." },
              { tag: "EVENTS", title: "Custom events", desc: "Track signups, clicks, and purchases, and break them down by plan, source, or anything else." },
              { tag: "FLAGS", title: "Feature flags", desc: "Release to 10% of visitors first. Turn it off without a deploy if something goes wrong." },
              { tag: "SPEED", title: "Page speed", desc: "Find the pages that feel slow to real visitors, and get a prompt to help your AI editor fix them." },
              { tag: "ERRORS", title: "Error tracking", desc: "Catch the JavaScript errors your visitors hit, grouped so you can fix the common ones first." },
              { tag: "SQL", title: "Ask your own questions", desc: "Query your data with SQL in the dashboard and export the results as CSV." },
              { tag: "AI", title: "Works with your AI editor", desc: "Connect Claude Code or Cursor and ask about your traffic in plain English." },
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

      {/* COMPARISON */}
      <section id="compare" className="section">
        <div className="wrap">
          <div className="eyebrow">Compare</div>
          <h2>How Iris compares.</h2>
          <p className="section-sub">
            PostHog, Umami, Plausible, and GA4 are good tools. Here is where each one fits.
          </p>

          <div className="compare-wrap">
            <table className="compare-table">
              <thead>
                <tr>
                  <th></th>
                  <th className="iris-col">Iris Analytics</th>
                  <th>PostHog (Self-Host)</th>
                  <th>Umami (Self-Host)</th>
                  <th>Plausible (Self-Host)</th>
                  <th>GA4</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>What you run</td>
                  <td className="iris-col">One app, about 40 MB of memory</td>
                  <td>14+ containers, 16 GB of memory</td>
                  <td>App + Postgres</td>
                  <td>App + ClickHouse + Postgres</td>
                  <td>Nothing, Google hosts it</td>
                </tr>
                <tr>
                  <td>Who holds the data</td>
                  <td className="iris-col">You</td>
                  <td>You</td>
                  <td>You</td>
                  <td>You</td>
                  <td>Google</td>
                </tr>
                <tr>
                  <td>Funnels</td>
                  <td className="iris-col">Yes</td>
                  <td>Yes, more advanced</td>
                  <td>Yes</td>
                  <td>Paid cloud only</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <td>Feature flags</td>
                  <td className="iris-col">Yes</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td>No</td>
                  <td>No</td>
                </tr>
                <tr>
                  <td>Error tracking</td>
                  <td className="iris-col">Yes</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td>No</td>
                  <td>No</td>
                </tr>
                <tr>
                  <td>Page speed from real visitors</td>
                  <td className="iris-col">Yes</td>
                  <td>Yes</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td>Manual setup</td>
                </tr>
                <tr>
                  <td>SQL in the dashboard</td>
                  <td className="iris-col">Yes</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td>No</td>
                  <td>Through BigQuery</td>
                </tr>
                <tr>
                  <td>Session replay</td>
                  <td className="iris-col">No</td>
                  <td>Yes</td>
                  <td>Yes</td>
                  <td>No</td>
                  <td>No</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="card" style={{ marginTop: 22, borderLeft: "4px solid var(--amber)", background: "var(--surface)" }}>
            <div className="mono" style={{ fontSize: 12, fontWeight: 700, color: "var(--amber)", marginBottom: 6 }}>
              WHEN TO PICK SOMETHING ELSE
            </div>
            <p style={{ margin: 0, fontSize: 14.5, color: "var(--muted)" }}>
              If you need session replay, single sign-on, or HIPAA compliance, or you handle tens of millions of events a day,
              <strong> PostHog Cloud</strong> is a better fit. For most side projects, startups, and small teams, Iris covers what you need.
            </p>
          </div>
          <div className="hero-cta-row" style={{ marginTop: 28, marginBottom: 0 }}>
            <strong>Try it with sample data:</strong>
            <button type="button" className="cmd-copy" onClick={copyHeroCmd}>
              <span style={{ color: "#8d82ff" }}>$</span>
              <span>docker run -p 8080:8080 ghcr.io/vatsalp117/iris:latest --demo</span>
              <span className="pill pill-violet" style={{ padding: "2px 7px", fontSize: 11 }}>
                {heroCopied ? "Copied ✓" : "Copy"}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* DEVELOPER QUICKSTART */}
      <section id="developers" className="section">
        <div className="wrap">
          <div className="eyebrow">Get started</div>
          <h2>Up and running in two steps.</h2>
          <p className="section-sub">
            Run Iris on your server, then add one script to your site.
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
              <span>{activeSnippet.file}</span>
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
