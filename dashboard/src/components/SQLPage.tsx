import { useState } from "react";
import { api, SiteStat, SQLQueryResult } from "../api";
import { Icon } from "./Icon";

interface Props {
    site: SiteStat;
}

export function SQLPage({ site }: Props) {
    const presets = [
        {
            label: "Top Pages (7d)",
            sql: `SELECT pathname, COUNT(*) AS views, COUNT(DISTINCT visitor_id) AS visitors\nFROM events\nWHERE site_id = '${site.site_id}' AND event_name = '$pageview'\nGROUP BY pathname\nORDER BY views DESC\nLIMIT 25`,
        },
        {
            label: "Custom Events & Props",
            sql: `SELECT event_name, COUNT(*) AS total, COUNT(DISTINCT visitor_id) AS users\nFROM events\nWHERE site_id = '${site.site_id}' AND event_name NOT LIKE '$%'\nGROUP BY event_name\nORDER BY total DESC\nLIMIT 25`,
        },
        {
            label: "Slowest LCP Routes",
            sql: `SELECT pathname,\n       ROUND(AVG(CAST(json_extract(properties, '$.$val') AS REAL)), 1) AS avg_lcp_ms,\n       COUNT(*) AS samples\nFROM events\nWHERE site_id = '${site.site_id}' AND event_name = '$web_vital'\n  AND json_extract(properties, '$.$name') = 'LCP'\nGROUP BY pathname\nORDER BY avg_lcp_ms DESC\nLIMIT 20`,
        },
        {
            label: "Recent 30 Events",
            sql: `SELECT local_day, event_name, pathname, referrer_host, screen_width, properties\nFROM events\nWHERE site_id = '${site.site_id}'\nORDER BY seq DESC\nLIMIT 30`,
        },
    ];

    const [query, setQuery] = useState(presets[0].sql);
    const [result, setResult] = useState<SQLQueryResult | null>(null);
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");

    async function run(sqlText = query) {
        setError("");
        setRunning(true);
        try {
            const res = await api.executeSQL(sqlText, 250);
            setResult(res);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Query failed");
        } finally {
            setRunning(false);
        }
    }

    function downloadCSV() {
        if (!result) return;
        const lines = [
            result.columns.join(","),
            ...result.rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")),
        ];
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `irisql-${site.site_id}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    return (
        <div className="page-stack">
            <section className="card">
                <div className="card-header">
                    <div>
                        <h2>IrisQL Read-Only Explorer</h2>
                        <p className="card-subtitle">Sandboxed SQLite read-only mode (PRAGMA query_only=ON · 2s timeout · max 250 rows)</p>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {presets.map((p) => (
                            <button
                                key={p.label}
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                    setQuery(p.sql);
                                    run(p.sql);
                                }}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <textarea
                        className="textarea"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                e.preventDefault();
                                run();
                            }
                        }}
                        aria-label="SQL query editor"
                    />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                            Press <strong>⌘Enter</strong> to execute · Tables: events, sessions, daily_site_metrics, daily_page_metrics, feature_flags, annotations
                        </span>
                        <button type="button" className="btn btn-primary" disabled={running} onClick={() => run()}>
                            <Icon name="database" size={14} /> {running ? "Executing…" : "Run Query"}
                        </button>
                    </div>
                    {error && <div className="error-banner">{error}</div>}
                </div>
            </section>

            {result && (
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Results ({result.row_count} rows{result.truncated ? ", truncated" : ""})</h3>
                            <p className="card-subtitle">Executed in {result.duration_ms}ms</p>
                        </div>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCSV}>
                            <Icon name="download" size={13} /> Export CSV
                        </button>
                    </div>
                    <div className="table-wrapper" tabIndex={0} role="region" aria-label="IrisQL query results">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    {result.columns.map((col) => (
                                        <th key={col}>{col}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {result.rows.map((row, rIdx) => (
                                    <tr key={rIdx}>
                                        {row.map((cell, cIdx) => (
                                            <td key={cIdx} className="mono" style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                {cell === null || cell === undefined ? "NULL" : String(cell)}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                                {result.rows.length === 0 && (
                                    <tr><td colSpan={Math.max(1, result.columns.length)} style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Query returned 0 rows.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>
            )}
        </div>
    );
}
