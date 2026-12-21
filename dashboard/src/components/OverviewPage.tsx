import { useMemo, useState } from "react";
import { api, OverviewResult, QueryFilter } from "../api";
import { Icon } from "./Icon";
import { ChartPoint, SparkAreaChart } from "./SparkAreaChart";

interface Props {
    siteId: string;
    overview: OverviewResult | null;
    filter: QueryFilter;
    loading: boolean;
    onFilterChange: (next: QueryFilter) => void;
    onAnnotationCreated: () => void;
}

function formatDuration(sec: number): string {
    if (!sec || sec <= 0) return "0s";
    const s = Math.round(sec);
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

function formatDelta(val: number | undefined, invert = false): { text: string; cls: string } {
    if (val === undefined || val === 0) return { text: "0% vs previous", cls: "" };
    const positive = val > 0;
    const isGood = invert ? !positive : positive;
    const sign = positive ? "+" : "";
    return {
        text: `${sign}${val.toFixed(1)}% vs previous`,
        cls: isGood ? "delta-up" : "delta-down",
    };
}

function formatBucketLabel(raw: string, granularity: "day" | "hour"): string {
    if (granularity === "hour") {
        return raw.slice(11, 16) || raw;
    }
    const parts = raw.split("-");
    if (parts.length === 3) {
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const m = Number(parts[1]) - 1;
        return `${months[m] ?? parts[1]} ${Number(parts[2])}`;
    }
    return raw;
}

function exportCSV(filename: string, headers: string[], rows: (string | number)[][]) {
    const lines = [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

export function OverviewPage({
    siteId,
    overview,
    filter,
    loading,
    onFilterChange,
    onAnnotationCreated,
}: Props) {
    const [showVisitors, setShowVisitors] = useState(true);
    const [showPageviews, setShowPageviews] = useState(true);
    const [showSessions, setShowSessions] = useState(false);
    const [pageTab, setPageTab] = useState<"top" | "entry" | "exit">("top");
    const [addingMarker, setAddingMarker] = useState(false);
    const [markerLabel, setMarkerLabel] = useState("");
    const [markerCategory, setMarkerCategory] = useState("deploy");
    const [markerSaving, setMarkerSaving] = useState(false);

    const chartData = useMemo<ChartPoint[]>(() => {
        if (!overview) return [];
        const prev = overview.previous_timeseries ?? [];
        return (overview.timeseries ?? []).map((b, i) => ({
            date: b.date,
            label: formatBucketLabel(b.date, overview.granularity),
            pageviews: b.pageviews,
            visitors: b.uniqueVisitors ?? 0,
            sessions: b.sessions ?? 0,
            prevPageviews: prev[i]?.pageviews,
            prevVisitors: prev[i]?.uniqueVisitors,
        }));
    }, [overview]);

    const current = overview?.trends.current;
    const change = overview?.trends.change;

    const activePages = useMemo(() => {
        if (!overview) return [];
        if (pageTab === "entry") return overview.entry_pages ?? [];
        if (pageTab === "exit") return overview.exit_pages ?? [];
        return overview.pages ?? [];
    }, [overview, pageTab]);

    const maxPageViews = Math.max(1, ...activePages.map((p) => p.pageviews));
    const maxRefVisitors = Math.max(1, ...(overview?.referrers ?? []).map((r) => r.visitors));
    const totalDevices = Math.max(1, (overview?.devices ?? []).reduce((sum, d) => sum + d.count, 0));

    const hasFilters = Boolean(filter.page || filter.referrer || filter.device);

    async function handleAddMarker(e: React.FormEvent) {
        e.preventDefault();
        if (!markerLabel.trim()) return;
        setMarkerSaving(true);
        try {
            await api.createAnnotation({
                site_id: siteId,
                label: markerLabel.trim(),
                category: markerCategory,
            });
            setMarkerLabel("");
            setAddingMarker(false);
            onAnnotationCreated();
        } finally {
            setMarkerSaving(false);
        }
    }

    const pvDelta = formatDelta(change?.pageviews);
    const uvDelta = formatDelta(change?.unique_visitors);
    const sessDelta = formatDelta(change?.sessions);
    const bounceDelta = formatDelta(change?.bounce_rate, true);
    const durDelta = formatDelta(change?.avg_duration_sec);

    return (
        <div className="page-stack">
            {hasFilters && (
                <div className="filter-bar" role="region" aria-label="Active filters">
                    <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>Active filters:</span>
                    {filter.page && (
                        <span className="filter-chip">
                            Page: {filter.page}
                            <button type="button" aria-label="Remove page filter" onClick={() => onFilterChange({ ...filter, page: undefined })}>
                                <Icon name="x" size={12} />
                            </button>
                        </span>
                    )}
                    {filter.referrer && (
                        <span className="filter-chip">
                            Referrer: {filter.referrer}
                            <button type="button" aria-label="Remove referrer filter" onClick={() => onFilterChange({ ...filter, referrer: undefined })}>
                                <Icon name="x" size={12} />
                            </button>
                        </span>
                    )}
                    {filter.device && (
                        <span className="filter-chip">
                            Device: {filter.device}
                            <button type="button" aria-label="Remove device filter" onClick={() => onFilterChange({ ...filter, device: undefined })}>
                                <Icon name="x" size={12} />
                            </button>
                        </span>
                    )}
                    <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onFilterChange({ compare: filter.compare })}
                    >
                        Clear all
                    </button>
                </div>
            )}

            {/* 5 Real KPI Cards (Unlocked Sessions!) */}
            <section className="metric-grid" aria-label="Key metrics">
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Pageviews</span><Icon name="trend" size={14} /></div>
                    <strong>{loading && !current ? "—" : (current?.pageviews ?? 0).toLocaleString()}</strong>
                    <small className={pvDelta.cls}>{pvDelta.text}</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Unique Visitors</span><Icon name="users" size={14} /></div>
                    <strong>{loading && !current ? "—" : (current?.unique_visitors ?? 0).toLocaleString()}</strong>
                    <small className={uvDelta.cls}>{uvDelta.text}</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Sessions</span><Icon name="activity" size={14} /></div>
                    <strong>{loading && !current ? "—" : (current?.sessions ?? 0).toLocaleString()}</strong>
                    <small className={sessDelta.cls} title={`${current?.views_per_session ?? 0} views/session · ${sessDelta.text}`}>
                        {current?.views_per_session ? `${current.views_per_session}/sess · ` : ""}{sessDelta.text.replace(" vs previous", "")}
                    </small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Bounce Rate</span><Icon name="external" size={14} /></div>
                    <strong>{loading && !current ? "—" : `${(current?.bounce_rate ?? 0).toFixed(1)}%`}</strong>
                    <small className={bounceDelta.cls}>{bounceDelta.text}</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Avg. Duration</span><Icon name="speed" size={14} /></div>
                    <strong>{loading && !current ? "—" : formatDuration(current?.avg_duration_sec ?? 0)}</strong>
                    <small className={durDelta.cls}>{durDelta.text}</small>
                </article>
            </section>

            {/* Main Traffic Chart + Deploy Markers */}
            <section className="card">
                <div className="card-header">
                    <div>
                        <h2>Traffic & Deploy Timeline</h2>
                        <p className="card-subtitle">
                            {overview?.granularity === "hour" ? "Hourly buckets" : "Daily buckets"} · Click any row below to cross-filter
                        </p>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                        <button type="button" className={`tab-btn ${showPageviews ? "active" : ""}`} aria-pressed={showPageviews} onClick={() => setShowPageviews((v) => !v)}>Pageviews</button>
                        <button type="button" className={`tab-btn ${showVisitors ? "active" : ""}`} aria-pressed={showVisitors} onClick={() => setShowVisitors((v) => !v)}>Visitors</button>
                        <button type="button" className={`tab-btn ${showSessions ? "active" : ""}`} aria-pressed={showSessions} onClick={() => setShowSessions((v) => !v)}>Sessions</button>
                        <button
                            type="button"
                            className={`tab-btn ${filter.compare ? "active" : ""}`}
                            aria-pressed={Boolean(filter.compare)}
                            onClick={() => onFilterChange({ ...filter, compare: !filter.compare })}
                        >
                            Compare
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingMarker((v) => !v)}>
                            <Icon name="plus" size={13} /> Deploy marker
                        </button>
                    </div>
                </div>

                {addingMarker && (
                    <form
                        onSubmit={handleAddMarker}
                        style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 20px", borderBottom: "1px solid var(--outline)", background: "var(--surface-low)" }}
                    >
                        <input
                            className="input"
                            style={{ maxWidth: 260 }}
                            placeholder="Label (e.g. v2.4.0 checkout deploy)"
                            value={markerLabel}
                            onChange={(e) => setMarkerLabel(e.target.value)}
                            required
                        />
                        <select className="input" style={{ maxWidth: 140 }} value={markerCategory} onChange={(e) => setMarkerCategory(e.target.value)}>
                            <option value="deploy">Deploy</option>
                            <option value="release">Release</option>
                            <option value="marketing">Marketing</option>
                            <option value="incident">Incident</option>
                        </select>
                        <button type="submit" className="btn btn-primary btn-sm" disabled={markerSaving}>
                            {markerSaving ? "Saving…" : "Mark today"}
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddingMarker(false)}>Cancel</button>
                    </form>
                )}

                <div className="card-body">
                    {loading && !overview ? (
                        <div className="skeleton" style={{ height: 270 }} />
                    ) : (
                        <SparkAreaChart
                            data={chartData}
                            showPageviews={showPageviews}
                            showVisitors={showVisitors}
                            showSessions={showSessions}
                            showCompare={Boolean(filter.compare)}
                            annotations={overview?.annotations ?? []}
                        />
                    )}
                </div>
            </section>

            {/* 3-Column Click-to-Cross-Filter Detail Grid */}
            <section className="grid-3">
                {/* Pages with Top / Entry / Exit */}
                <div className="card">
                    <div className="card-header" style={{ flexWrap: "nowrap" }}>
                        <div style={{ minWidth: 0 }}>
                            <h3>Pages</h3>
                            <p className="card-subtitle">Click to filter</p>
                        </div>
                        <div style={{ display: "flex", gap: 4, alignItems: "center", flexShrink: 0 }}>
                            <div className="tab-group">
                                {(["top", "entry", "exit"] as const).map((tab) => (
                                    <button key={tab} type="button" className={`tab-btn ${pageTab === tab ? "active" : ""}`} style={{ padding: "4px 7px" }} onClick={() => setPageTab(tab)}>
                                        {tab[0].toUpperCase() + tab.slice(1)}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 26, height: 26 }}
                                title="Export CSV"
                                aria-label="Export pages CSV"
                                onClick={() => exportCSV(`${siteId}-${pageTab}-pages.csv`, ["Pathname", "Count"], activePages.map((p) => [p.url, p.pageviews]))}
                            >
                                <Icon name="download" size={12} />
                            </button>
                        </div>
                    </div>
                    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Pages table">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Path</th>
                                    <th className="num">{pageTab === "top" ? "Views" : pageTab === "entry" ? "Entries" : "Exits"}</th>
                                    <th className="num" style={{ width: 72 }}>Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                {activePages.slice(0, 12).map((p) => (
                                    <tr
                                        key={p.url}
                                        className={`clickable ${filter.page === p.url ? "active-row" : ""}`}
                                        onClick={() => onFilterChange({ ...filter, page: filter.page === p.url ? undefined : p.url })}
                                    >
                                        <td className="mono" style={{ maxWidth: 190, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.url}>
                                            {p.url}
                                        </td>
                                        <td className="num">{p.pageviews.toLocaleString()}</td>
                                        <td className="row-bar-cell">
                                            <div className="row-bar-track">
                                                <div className="row-bar-fill" style={{ width: `${Math.max(4, (p.pageviews / maxPageViews) * 100)}%` }} />
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {activePages.length === 0 && (
                                    <tr><td colSpan={3} style={{ color: "var(--text-muted)", textAlign: "center", padding: 24 }}>No pageviews recorded in this window.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Referrers */}
                <div className="card">
                    <div className="card-header">
                        <div>
                            <h3>Top Referrers</h3>
                            <p className="card-subtitle">Click a source to filter</p>
                        </div>
                        <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 28, height: 28 }}
                            title="Export CSV"
                            aria-label="Export referrers CSV"
                            onClick={() => exportCSV(`${siteId}-referrers.csv`, ["Referrer", "Visitors"], (overview?.referrers ?? []).map((r) => [r.referrer, r.visitors]))}
                        >
                            <Icon name="download" size={13} />
                        </button>
                    </div>
                    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Referrers table">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Source</th>
                                    <th className="num">Visitors</th>
                                    <th className="num" style={{ width: 72 }}>Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(overview?.referrers ?? []).slice(0, 12).map((r) => (
                                    <tr
                                        key={r.referrer}
                                        className={`clickable ${filter.referrer === r.referrer ? "active-row" : ""}`}
                                        onClick={() => onFilterChange({ ...filter, referrer: filter.referrer === r.referrer ? undefined : r.referrer })}
                                    >
                                        <td className="mono">{r.referrer}</td>
                                        <td className="num">{r.visitors.toLocaleString()}</td>
                                        <td className="row-bar-cell">
                                            <div className="row-bar-track">
                                                <div className="row-bar-fill" style={{ width: `${Math.max(4, (r.visitors / maxRefVisitors) * 100)}%` }} />
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {(overview?.referrers ?? []).length === 0 && (
                                    <tr><td colSpan={3} style={{ color: "var(--text-muted)", textAlign: "center", padding: 24 }}>No external referrers yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Devices */}
                <div className="card">
                    <div className="card-header">
                        <div>
                            <h3>Devices</h3>
                            <p className="card-subtitle">By viewport width · Click to filter</p>
                        </div>
                    </div>
                    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Devices table">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Device</th>
                                    <th className="num">Views</th>
                                    <th className="num">Share</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(overview?.devices ?? []).map((d) => {
                                    const pct = Math.round((d.count / totalDevices) * 100);
                                    return (
                                        <tr
                                            key={d.device}
                                            className={`clickable ${filter.device === d.device ? "active-row" : ""}`}
                                            onClick={() => onFilterChange({ ...filter, device: filter.device === d.device ? undefined : d.device })}
                                        >
                                            <td>
                                                <strong>{d.device}</strong>
                                                <div className="row-bar-track" style={{ marginTop: 6 }}>
                                                    <div className="row-bar-fill" style={{ width: `${Math.max(3, pct)}%` }} />
                                                </div>
                                            </td>
                                            <td className="num">{d.count.toLocaleString()}</td>
                                            <td className="num">{pct}%</td>
                                        </tr>
                                    );
                                })}
                                {(overview?.devices ?? []).length === 0 && (
                                    <tr><td colSpan={3} style={{ color: "var(--text-muted)", textAlign: "center", padding: 24 }}>No device signals yet.</td></tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>
        </div>
    );
}
