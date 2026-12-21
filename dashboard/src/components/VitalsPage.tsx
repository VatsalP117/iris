import { useMemo, useState } from "react";
import { PagePerformanceStat, PerformanceScore, VitalDistribution, VitalStat } from "../api";
import { Icon } from "./Icon";

interface Props {
    vitals: VitalStat[];
    distributions: VitalDistribution[];
    pages: PagePerformanceStat[];
    score: PerformanceScore | null;
    loading: boolean;
}

const THRESHOLDS: Record<string, { good: number; poor: number; maxBar: number; format: (v: number) => string; desc: string }> = {
    LCP: { good: 2500, poor: 4000, maxBar: 5000, format: (v) => `${(v / 1000).toFixed(2)}s`, desc: "Largest Contentful Paint (≤2.5s good)" },
    INP: { good: 200, poor: 500, maxBar: 700, format: (v) => `${Math.round(v)}ms`, desc: "Interaction to Next Paint (≤200ms good)" },
    CLS: { good: 0.1, poor: 0.25, maxBar: 0.35, format: (v) => v.toFixed(3), desc: "Cumulative Layout Shift (≤0.1 good)" },
};

function rateMetric(name: string, val: number | null | undefined): "good" | "needs-improvement" | "poor" | "unknown" {
    if (val === null || val === undefined) return "unknown";
    const t = THRESHOLDS[name];
    if (!t) return "unknown";
    if (val <= t.good) return "good";
    if (val <= t.poor) return "needs-improvement";
    return "poor";
}

function ratingBadge(rating: string) {
    if (rating === "good") return { cls: "badge badge-good", text: "Good" };
    if (rating === "needs-improvement") return { cls: "badge badge-warn", text: "Needs work" };
    if (rating === "poor") return { cls: "badge badge-poor", text: "Poor" };
    return { cls: "badge badge-muted", text: "No data" };
}

function ratingColor(rating: string): string {
    if (rating === "good") return "var(--success)";
    if (rating === "needs-improvement") return "var(--warning)";
    if (rating === "poor") return "var(--danger)";
    return "var(--outline-strong)";
}

export function VitalsPage({ vitals, distributions, pages, score, loading }: Props) {
    const [search, setSearch] = useState("");
    const [severityFilter, setSeverityFilter] = useState<"all" | "poor" | "needs-improvement" | "good">("all");
    const [copiedURL, setCopiedURL] = useState("");

    const vitalMap = useMemo(() => new Map(vitals.map((v) => [v.name, v.value])), [vitals]);

    const filteredPages = useMemo(() => {
        const q = search.trim().toLowerCase();
        return pages.filter((p) => {
            if (q && !p.url.toLowerCase().includes(q)) return false;
            if (severityFilter === "all") return true;
            const ratings = [rateMetric("LCP", p.lcp), rateMetric("INP", p.inp), rateMetric("CLS", p.cls)];
            if (severityFilter === "poor") return ratings.includes("poor");
            if (severityFilter === "needs-improvement") return ratings.includes("needs-improvement") && !ratings.includes("poor");
            return ratings.every((r) => r === "good" || r === "unknown");
        });
    }, [pages, search, severityFilter]);

    function copyFixPrompt(p: PagePerformanceStat) {
        const prompt = [
            `Optimize Core Web Vitals on route "${p.url}" (${p.traffic} pageviews in selected window):`,
            p.lcp !== null ? `- p75 LCP: ${(p.lcp / 1000).toFixed(2)}s (${rateMetric("LCP", p.lcp)})` : null,
            p.inp !== null ? `- p75 INP: ${Math.round(p.inp)}ms (${rateMetric("INP", p.inp)})` : null,
            p.cls !== null ? `- p75 CLS: ${p.cls.toFixed(3)} (${rateMetric("CLS", p.cls)})` : null,
            "Please inspect the component/route rendering this path, identify the root causes (render-blocking assets, unoptimized hero images, long main-thread tasks, or missing image dimensions), and implement targeted fixes.",
        ].filter(Boolean).join("\n");
        navigator.clipboard?.writeText(prompt);
        setCopiedURL(p.url);
        setTimeout(() => setCopiedURL(""), 1800);
    }

    const overallColor = ratingColor(score?.rating ?? "unknown");
    const scorePct = score ? Math.max(0, Math.min(100, score.score)) : 0;

    return (
        <div className="page-stack">
            {/* 3 P75 Summary Cards with Real Proportional Threshold Bars */}
            <section className="metric-grid metric-grid-3">
                {(["LCP", "INP", "CLS"] as const).map((metric) => {
                    const val = vitalMap.get(metric);
                    const meta = THRESHOLDS[metric];
                    const rating = rateMetric(metric, val);
                    const badge = ratingBadge(rating);
                    const fillPct = val !== undefined ? Math.min(100, Math.max(6, (val / meta.maxBar) * 100)) : 0;

                    return (
                        <article key={metric} className="metric-card">
                            <div className="metric-card-heading">
                                <span>{metric} (p75)</span>
                                <span className={badge.cls}>{badge.text}</span>
                            </div>
                            <strong>{loading && val === undefined ? "—" : val !== undefined ? meta.format(val) : "No data"}</strong>
                            <div className="row-bar-track" style={{ margin: "6px 0 8px" }}>
                                <div className="row-bar-fill" style={{ width: `${fillPct}%`, background: ratingColor(rating) }} />
                            </div>
                            <small>{meta.desc}</small>
                        </article>
                    );
                })}
            </section>

            {/* Distribution + Overall Score */}
            <div className="grid-2">
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>User Experience Distribution</h3>
                            <p className="card-subtitle">Real-user share of Good / Needs Work / Poor samples</p>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                        {distributions.length === 0 ? (
                            <p className="mono" style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>
                                Enable <code>autocapture: &#123; webvitals: true &#125;</code> in Iris SDK to collect real-user LCP, INP, and CLS.
                            </p>
                        ) : (
                            distributions.map((d) => {
                                const tot = Math.max(1, d.total);
                                const gPct = Math.round((d.good / tot) * 100);
                                const wPct = Math.round((d.needs_improvement / tot) * 100);
                                const pPct = Math.max(0, 100 - gPct - wPct);
                                return (
                                    <div key={d.name}>
                                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }} className="mono tabular">
                                            <strong>{d.name}</strong>
                                            <span style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                                {gPct}% good · {wPct}% warn · {pPct}% poor ({d.total.toLocaleString()} samples)
                                            </span>
                                        </div>
                                        <div style={{ display: "flex", height: 12, overflow: "hidden", borderRadius: 2, background: "var(--surface-low)" }}>
                                            {gPct > 0 && <div style={{ width: `${gPct}%`, background: "var(--success)" }} title={`Good: ${d.good}`} />}
                                            {wPct > 0 && <div style={{ width: `${wPct}%`, background: "var(--warning)" }} title={`Needs work: ${d.needs_improvement}`} />}
                                            {pPct > 0 && <div style={{ width: `${pPct}%`, background: "var(--danger)" }} title={`Poor: ${d.poor}`} />}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </section>

                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Overall Performance Score</h3>
                            <p className="card-subtitle">Weighted from p75 real-user Core Web Vitals</p>
                        </div>
                        <span className={ratingBadge(score?.rating ?? "unknown").cls}>
                            {ratingBadge(score?.rating ?? "unknown").text}
                        </span>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                        <div
                            className="score-ring"
                            role="meter"
                            aria-label="Overall Web Vitals score"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={scorePct}
                            style={{ background: `conic-gradient(${overallColor} ${scorePct * 3.6}deg, var(--surface-high) 0deg)` }}
                        >
                            <div className="score-ring-inner">
                                <strong>{score ? score.score : "—"}</strong>
                                <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>/ 100</span>
                            </div>
                        </div>
                        <div className="mono tabular" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                            Based on {(score?.sample_size ?? 0).toLocaleString()} real-user measurements
                        </div>
                    </div>
                </section>
            </div>

            {/* Filterable Semantic Pages to Monitor Table + Copy AI Fix Prompt */}
            <section className="card">
                <div className="card-header">
                    <div>
                        <h3>Pages to Monitor</h3>
                        <p className="card-subtitle">Sorted by severity & traffic · Copy an AI agent fix prompt for any slow route</p>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                        <input
                            type="search"
                            className="input"
                            style={{ width: 190 }}
                            placeholder="Search path…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <div className="tab-group">
                            {(["all", "poor", "needs-improvement", "good"] as const).map((f) => (
                                <button key={f} type="button" className={`tab-btn ${severityFilter === f ? "active" : ""}`} onClick={() => setSeverityFilter(f)}>
                                    {f === "all" ? "All" : f === "needs-improvement" ? "Warn" : f[0].toUpperCase() + f.slice(1)}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Page Web Vitals performance">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Page</th>
                                <th className="num">LCP</th>
                                <th className="num">INP</th>
                                <th className="num">CLS</th>
                                <th className="num">Views</th>
                                <th style={{ width: 150 }}>AI Fix</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredPages.map((p) => (
                                <tr key={p.url}>
                                    <td className="mono">{p.url}</td>
                                    <td className="num">
                                        {p.lcp !== null ? <span className={ratingBadge(rateMetric("LCP", p.lcp)).cls}>{(p.lcp / 1000).toFixed(2)}s</span> : "—"}
                                    </td>
                                    <td className="num">
                                        {p.inp !== null ? <span className={ratingBadge(rateMetric("INP", p.inp)).cls}>{Math.round(p.inp)}ms</span> : "—"}
                                    </td>
                                    <td className="num">
                                        {p.cls !== null ? <span className={ratingBadge(rateMetric("CLS", p.cls)).cls}>{p.cls.toFixed(3)}</span> : "—"}
                                    </td>
                                    <td className="num">{p.traffic.toLocaleString()}</td>
                                    <td>
                                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyFixPrompt(p)}>
                                            <Icon name={copiedURL === p.url ? "check" : "copy"} size={12} />
                                            {copiedURL === p.url ? "Copied ✓" : "AI Fix Prompt"}
                                        </button>
                                    </td>
                                </tr>
                            ))}
                            {filteredPages.length === 0 && (
                                <tr>
                                    <td colSpan={6} style={{ padding: 28, textAlign: "center", color: "var(--text-muted)" }}>
                                        No pages match this filter.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
}
