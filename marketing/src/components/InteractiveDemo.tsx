import { useState } from "react";

type DemoTab = "overview" | "funnels" | "flags" | "vitals" | "sql" | "mcp";

const PAGES = [
  { path: "/", views: 18420, ref: "news.ycombinator.com" },
  { path: "/docs", views: 9640, ref: "github.com" },
  { path: "/pricing", views: 5120, ref: "news.ycombinator.com" },
  { path: "/benchmarks", views: 3890, ref: "x.com" },
];

const REFERRERS = [
  { host: "news.ycombinator.com", visitors: 6840 },
  { host: "github.com", visitors: 4210 },
  { host: "x.com", visitors: 2390 },
  { host: "google.com", visitors: 1920 },
];

export function InteractiveDemo() {
  const [tab, setTab] = useState<DemoTab>("overview");
  const [selectedRef, setSelectedRef] = useState<string | null>(null);
  const [rollout, setRollout] = useState(50);
  const [testUser, setTestUser] = useState("dev-42");
  const [sqlOutput, setSqlOutput] = useState<string[][]>([
    ["/", "18420", "11204"],
    ["/docs", "9640", "6812"],
    ["/pricing", "5120", "3910"],
  ]);

  // Deterministic preview hash matching backend SHA-256 bucketing idea
  const userBucket = Array.from(testUser).reduce((acc, c) => (acc * 31 + c.charCodeAt(0)) % 100, 7);
  const flagActive = userBucket < rollout;

  const mult = selectedRef === "news.ycombinator.com" ? 0.44 : selectedRef === "github.com" ? 0.28 : selectedRef ? 0.16 : 1;
  const pv = Math.round(37070 * mult);
  const uv = Math.round(15360 * mult);
  const bounce = selectedRef === "github.com" ? "29.4%" : selectedRef === "news.ycombinator.com" ? "41.2%" : "36.8%";

  return (
    <div id="demo" className="demo-frame">
      <div className="demo-topbar">
        <div className="demo-tabs" role="tablist" aria-label="Interactive Iris Product OS demo">
          {([
            ["overview", "01 Overview"],
            ["funnels", "02 Funnels"],
            ["flags", "03 Feature Flags"],
            ["vitals", "04 Web Vitals"],
            ["sql", "05 IrisQL"],
            ["mcp", "06 MCP Agent"],
          ] as [DemoTab, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`demo-tab ${tab === id ? "active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="pill pill-green">
          <span>●</span> 19 online now · Live Playground
        </div>
      </div>

      <div className="demo-body">
        {tab === "overview" && (
          <div>
            {selectedRef && (
              <div style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
                <span className="pill pill-violet">Filtered: Referrer = {selectedRef}</span>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedRef(null)}>
                  Clear filter
                </button>
              </div>
            )}
            <div className="grid-4" style={{ marginBottom: 18 }}>
              <div className="card" style={{ padding: 14 }}>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>PAGEVIEWS</div>
                <strong className="tabular" style={{ fontSize: 26 }}>{pv.toLocaleString()}</strong>
                <div className="mono" style={{ fontSize: 11, color: "var(--green)" }}>+24.8% vs prev</div>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>UNIQUE VISITORS</div>
                <strong className="tabular" style={{ fontSize: 26 }}>{uv.toLocaleString()}</strong>
                <div className="mono" style={{ fontSize: 11, color: "var(--green)" }}>+19.1% vs prev</div>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>BOUNCE RATE</div>
                <strong className="tabular" style={{ fontSize: 26 }}>{bounce}</strong>
                <div className="mono" style={{ fontSize: 11, color: "var(--green)" }}>-3.2% vs prev</div>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>AVG DURATION</div>
                <strong className="tabular" style={{ fontSize: 26 }}>2m 14s</strong>
                <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>2.4 views/session</div>
              </div>
            </div>

            <div className="grid-2">
              <div>
                <div className="mono" style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 6 }}>
                  TOP PAGES (REAL-TIME CROSS-FILTERED)
                </div>
                <table className="mini-table">
                  <thead><tr><th>Path</th><th style={{ textAlign: "right" }}>Views</th></tr></thead>
                  <tbody>
                    {PAGES.map((p) => (
                      <tr key={p.path}>
                        <td className="mono">{p.path}</td>
                        <td className="mono tabular" style={{ textAlign: "right" }}>{Math.round(p.views * mult).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <div className="mono" style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 6 }}>
                  TOP REFERRERS — CLICK ANY ROW TO CROSS-FILTER ↓
                </div>
                <table className="mini-table">
                  <thead><tr><th>Source</th><th style={{ textAlign: "right" }}>Visitors</th></tr></thead>
                  <tbody>
                    {REFERRERS.map((r) => (
                      <tr
                        key={r.host}
                        className={`clickable ${selectedRef === r.host ? "selected" : ""}`}
                        onClick={() => setSelectedRef(selectedRef === r.host ? null : r.host)}
                      >
                        <td className="mono">{r.host}</td>
                        <td className="mono tabular" style={{ textAlign: "right" }}>{r.visitors.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "funnels" && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div>
                <strong>Launch Signup Funnel</strong>
                <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>Ordered conversion within 30m window · computed directly over raw events</div>
              </div>
              <span className="pill pill-violet">14.2% end-to-end</span>
            </div>
            {[
              { step: "1. Pageview /", count: 15360, pct: 100, meta: "Entry cohort" },
              { step: "2. Pageview /pricing", count: 4820, pct: 31.4, meta: "31.4% from prev · 42s median" },
              { step: "3. Event signup_clicked", count: 2180, pct: 14.2, meta: "45.2% from prev · 18s median" },
            ].map((s) => (
              <div key={s.step} style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                  <strong className="mono">{s.step}</strong>
                  <span className="mono" style={{ color: "var(--muted)", fontSize: 12 }}>{s.meta}</span>
                </div>
                <div style={{ background: "var(--surface-low)", height: 30, borderRadius: 3 }}>
                  <div style={{ width: `${s.pct}%`, background: "var(--violet)", color: "#fff", height: "100%", display: "flex", alignItems: "center", padding: "0 10px", fontFamily: "var(--font-mono)", fontSize: 12, fontWeight: 600, minWidth: 96 }}>
                    {s.count.toLocaleString()} ({s.pct}%)
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "flags" && (
          <div className="grid-2">
            <div>
              <strong>new-checkout-flow</strong>
              <p style={{ fontSize: 13.5, color: "var(--muted)", margin: "4px 0 12px" }}>
                Drag rollout percentage or change visitor ID — evaluated in <strong>946 ns</strong> from Go RAM cache.
              </p>
              <label className="mono" style={{ display: "block", fontSize: 12, marginBottom: 6 }}>
                Rollout percentage: <strong>{rollout}%</strong>
              </label>
              <input type="range" min={0} max={100} value={rollout} onChange={(e) => setRollout(Number(e.target.value))} style={{ width: "100%", marginBottom: 14 }} />
              <label className="mono" style={{ display: "block", fontSize: 12, marginBottom: 6 }}>
                Test distinct_id (deterministic bucket #{userBucket}):
              </label>
              <input
                value={testUser}
                onChange={(e) => setTestUser(e.target.value)}
                className="mono"
                style={{ width: "100%", padding: "8px 10px", border: "1px solid var(--rule-strong)", borderRadius: 3, background: "var(--paper)" }}
              />
            </div>
            <div className="code-box">
              <div className="code-head">
                <span>GET /api/flags/evaluate?distinct_id={testUser}</span>
                <span className={`pill ${flagActive ? "pill-green" : "pill-amber"}`}>{flagActive ? "ENABLED" : "CONTROL"}</span>
              </div>
              <pre>{JSON.stringify({ site_id: "acme", flags: { "new-checkout-flow": flagActive, "iris-dark-mode": true } }, null, 2)}</pre>
            </div>
          </div>
        )}

        {tab === "vitals" && (
          <div className="grid-3">
            <div className="card">
              <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>LCP (p75)</div>
              <strong style={{ fontSize: 32 }}>1.42s</strong>
              <div style={{ marginTop: 6 }}><span className="pill pill-green">Good · 89% pass</span></div>
            </div>
            <div className="card">
              <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>INP (p75)</div>
              <strong style={{ fontSize: 32 }}>84ms</strong>
              <div style={{ marginTop: 6 }}><span className="pill pill-green">Good · 94% pass</span></div>
            </div>
            <div className="card">
              <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>CLS (p75)</div>
              <strong style={{ fontSize: 32 }}>0.024</strong>
              <div style={{ marginTop: 6 }}><span className="pill pill-green">Good · 97% pass</span></div>
            </div>
          </div>
        )}

        {tab === "sql" && (
          <div className="grid-2">
            <div className="code-box">
              <div className="code-head">
                <span>IrisQL (PRAGMA query_only = ON)</span>
                <button
                  type="button"
                  className="btn btn-violet btn-sm"
                  onClick={() => setSqlOutput([["/pricing", "5120", "3910"], ["/docs", "9640", "6812"], ["/", "18420", "11204"]])}
                >
                  Run (0.8ms)
                </button>
              </div>
              <pre>{`SELECT pathname,
       COUNT(*) AS views,
       COUNT(DISTINCT visitor_id) AS visitors
FROM events
WHERE event_name = '$pageview'
GROUP BY pathname
ORDER BY views DESC;`}</pre>
            </div>
            <div>
              <table className="mini-table">
                <thead><tr><th>pathname</th><th style={{ textAlign: "right" }}>views</th><th style={{ textAlign: "right" }}>visitors</th></tr></thead>
                <tbody>
                  {sqlOutput.map((r) => (
                    <tr key={r[0]}>
                      <td className="mono">{r[0]}</td>
                      <td className="mono tabular" style={{ textAlign: "right" }}>{r[1]}</td>
                      <td className="mono tabular" style={{ textAlign: "right" }}>{r[2]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "mcp" && (
          <div className="code-box">
            <div className="code-head">
              <span>iris-server mcp · Claude Code / Cursor / Antigravity</span>
              <span className="pill pill-green">7 native tools</span>
            </div>
            <pre>{`You: "Did Tuesday's deploy hurt LCP or signup funnel conversion?"

Agent → calls iris_get_vitals(site_id="acme")
      → calls iris_query_funnel(steps=["/", "/pricing", "signup_clicked"])
      → calls iris_get_errors(site_id="acme")

Agent: "LCP stayed green (1.42s), zero new $exception spikes, and /pricing →
        signup_clicked conversion jumped +6.4% after v2.4.0."`}</pre>
          </div>
        )}
      </div>
    </div>
  );
}
