import { useState } from "react";

const TIERS = [
  { label: "50k / mo", events: 50_000, plausible: 19, posthogCloud: 0 },
  { label: "250k / mo", events: 250_000, plausible: 49, posthogCloud: 0 },
  { label: "1M / mo", events: 1_000_000, plausible: 99, posthogCloud: 0 },
  { label: "5M / mo", events: 5_000_000, plausible: 199, posthogCloud: 220 },
  { label: "10M / mo", events: 10_000_000, plausible: 299, posthogCloud: 450 },
];

export function StackCalculator() {
  const [tierIdx, setTierIdx] = useState(2);
  const tier = TIERS[tierIdx];
  const sqliteGB = ((tier.events * 0.45) / 1_000_000).toFixed(2);

  return (
    <div className="card" style={{ padding: 26 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <div>
          <div className="eyebrow">Stack-Collapse Calculator</div>
          <h3 style={{ margin: "6px 0 0", fontSize: 22 }}>Slide your monthly volume: <span style={{ color: "var(--violet)" }}>{tier.label}</span></h3>
        </div>
        <div className="mono" style={{ fontSize: 12.5, color: "var(--muted)" }}>
          Est. SQLite footprint: <strong>~{sqliteGB} GB/mo</strong> (with automatic retention pruning)
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={TIERS.length - 1}
        step={1}
        value={tierIdx}
        aria-label="Monthly event volume"
        onChange={(e) => setTierIdx(Number(e.target.value))}
        style={{ width: "100%", marginBottom: 24 }}
      />

      <div className="grid-3">
        <div className="card" style={{ borderColor: "var(--violet)", background: "rgba(91, 77, 230, 0.04)" }}>
          <span className="pill pill-violet">IRIS ANALYTICS (SELF-HOSTED)</span>
          <div className="tabular" style={{ fontSize: 38, fontWeight: 700, margin: "12px 0 4px" }}>$5<span style={{ fontSize: 15, fontWeight: 500, color: "var(--muted)" }}>/mo VPS</span></div>
          <ul className="mono" style={{ fontSize: 12, paddingLeft: 18, margin: "10px 0 0", color: "var(--muted)" }}>
            <li><strong>1</strong> Go binary (13 MB)</li>
            <li><strong>1</strong> SQLite WAL file (backup via <code>cp</code>)</li>
            <li><strong>~40 MB</strong> idle RAM</li>
            <li>Analytics + Funnels + Flags + Vitals + MCP</li>
          </ul>
        </div>

        <div className="card">
          <span className="pill pill-amber">POSTHOG (SELF-HOSTED / CLOUD)</span>
          <div className="tabular" style={{ fontSize: 38, fontWeight: 700, margin: "12px 0 4px" }}>
            {tier.posthogCloud === 0 ? "$0" : `$${tier.posthogCloud}`}
            <span style={{ fontSize: 15, fontWeight: 500, color: "var(--muted)" }}>/mo cloud</span>
          </div>
          <ul className="mono" style={{ fontSize: 12, paddingLeft: 18, margin: "10px 0 0", color: "var(--muted)" }}>
            <li>Self-hosting requires <strong>14+ containers</strong></li>
            <li>ClickHouse + Kafka + Postgres + Redis + MinIO</li>
            <li><strong>16+ GB RAM</strong> recommended</li>
            <li>Amazing at scale, heavy for small teams</li>
          </ul>
        </div>

        <div className="card">
          <span className="pill pill-red">PLAUSIBLE / FATHOM CLOUD</span>
          <div className="tabular" style={{ fontSize: 38, fontWeight: 700, margin: "12px 0 4px" }}>
            ${tier.plausible}
            <span style={{ fontSize: 15, fontWeight: 500, color: "var(--muted)" }}>/mo</span>
          </div>
          <ul className="mono" style={{ fontSize: 12, paddingLeft: 18, margin: "10px 0 0", color: "var(--muted)" }}>
            <li>Clean web pageviews only</li>
            <li>No feature flags, no error tracking, no IrisQL</li>
            <li>No built-in Core Web Vitals or MCP server</li>
            <li>Self-hosting still needs ClickHouse + Postgres</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
