import { useEffect, useMemo, useState } from "react";
import { api, CustomEventsResult, CustomEventTimeSeriesBucket, PropertyBreakdown, SiteStat } from "../api";
import { DateWindow } from "../App";
import { Icon } from "./Icon";
import { ChartPoint, SparkAreaChart } from "./SparkAreaChart";

interface Props {
    site: SiteStat;
    dateWindow: DateWindow;
}

export function EventsPage({ site, dateWindow }: Props) {
    const [data, setData] = useState<CustomEventsResult | null>(null);
    const [selectedEvent, setSelectedEvent] = useState<string>("");
    const [series, setSeries] = useState<CustomEventTimeSeriesBucket[]>([]);
    const [properties, setProperties] = useState<PropertyBreakdown[]>([]);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        const ctrl = new AbortController();
        setLoading(true);
        setSelectedEvent("");
        setSeries([]);
        setProperties([]);

        api.customEvents(site.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal)
            .then((res) => {
                setData(res);
                if (res.events.length > 0) setSelectedEvent(res.events[0].event_name);
            })
            .catch((e) => { if (e?.name !== "AbortError") console.error(e); })
            .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });

        return () => ctrl.abort();
    }, [dateWindow.queryFrom, dateWindow.queryTo, site.site_id]);

    useEffect(() => {
        if (!selectedEvent) return;
        const ctrl = new AbortController();
        Promise.all([
            api.customEventTimeseries(site.site_id, selectedEvent, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
            api.customEventProperties(site.site_id, selectedEvent, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
        ])
            .then(([ts, props]) => {
                setSeries(ts ?? []);
                setProperties(props ?? []);
            })
            .catch((e) => { if (e?.name !== "AbortError") console.error(e); });
        return () => ctrl.abort();
    }, [dateWindow.queryFrom, dateWindow.queryTo, selectedEvent, site.site_id]);

    const filteredEvents = useMemo(() => {
        const q = search.trim().toLowerCase();
        return (data?.events ?? []).filter((e) => !q || e.event_name.toLowerCase().includes(q));
    }, [data, search]);

    const chartPoints = useMemo<ChartPoint[]>(() =>
        series.map((b) => ({
            date: b.date,
            label: b.date.slice(5),
            pageviews: b.count,
            visitors: 0,
            sessions: 0,
        })), [series]);

    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
    const sdkSnippet = `import { Iris } from "iris-analytics";

const iris = new Iris({
  host: "${origin}",
  siteId: "${site.site_id}",
  autocapture: { pageviews: true, webvitals: true },
});
iris.start();

iris.track("checkout_completed", {
  plan: "pro",
  billing: "annual",
});`;

    return (
        <div className="page-stack">
            <section className="metric-grid metric-grid-3">
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Total Events</span><Icon name="activity" size={14} /></div>
                    <strong>{loading && !data ? "—" : (data?.summary.total_events ?? 0).toLocaleString()}</strong>
                    <small className={(data?.summary.change_percent ?? 0) >= 0 ? "delta-up" : "delta-down"}>
                        {(data?.summary.change_percent ?? 0) >= 0 ? "+" : ""}{(data?.summary.change_percent ?? 0).toFixed(1)}% vs previous
                    </small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Unique Users</span><Icon name="users" size={14} /></div>
                    <strong>{loading && !data ? "—" : (data?.summary.unique_users ?? 0).toLocaleString()}</strong>
                    <small>Triggered at least one custom event</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Session Conversion</span><Icon name="trend" size={14} /></div>
                    <strong>{loading && !data ? "—" : `${(data?.summary.conversion_rate ?? 0).toFixed(1)}%`}</strong>
                    <small>Sessions with ≥1 custom event</small>
                </article>
            </section>

            {selectedEvent && (
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h2>Event Trend: <span className="mono">{selectedEvent}</span></h2>
                            <p className="card-subtitle">Daily volume for selected custom event</p>
                        </div>
                    </div>
                    <div className="card-body">
                        <SparkAreaChart data={chartPoints} showPageviews showVisitors={false} singleSeriesLabel={selectedEvent} height={240} />
                    </div>
                </section>
            )}

            <div className="grid-2">
                {/* Tracked Events Table */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Tracked Events</h3>
                            <p className="card-subtitle">Select an event to inspect properties & trend</p>
                        </div>
                        <input
                            type="search"
                            className="input"
                            style={{ maxWidth: 200 }}
                            placeholder="Filter events…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                    </div>
                    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Tracked events">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Event Name</th>
                                    <th className="num">Count</th>
                                    <th className="num">Users</th>
                                    <th className="num">Trend</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredEvents.map((ev) => (
                                    <tr
                                        key={ev.event_name}
                                        className={`clickable ${selectedEvent === ev.event_name ? "active-row" : ""}`}
                                        onClick={() => setSelectedEvent(ev.event_name)}
                                    >
                                        <td className="mono">{ev.event_name}</td>
                                        <td className="num">{ev.total_count.toLocaleString()}</td>
                                        <td className="num">{ev.unique_users.toLocaleString()}</td>
                                        <td className={`num ${ev.change_percent >= 0 ? "delta-up" : "delta-down"}`}>
                                            {ev.change_percent >= 0 ? "+" : ""}{ev.change_percent.toFixed(1)}%
                                        </td>
                                    </tr>
                                ))}
                                {!loading && filteredEvents.length === 0 && (
                                    <tr>
                                        <td colSpan={4} style={{ padding: 28, textAlign: "center", color: "var(--text-muted)" }}>
                                            No custom events yet. Call <code>iris.track("signup")</code> or add <code>data-iris-event</code> to any button.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </section>

                {/* NEW: Event Property Breakdowns */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Property Breakdowns</h3>
                            <p className="card-subtitle">
                                {selectedEvent ? `JSON properties captured on ${selectedEvent}` : "Select a custom event to inspect properties"}
                            </p>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                        {properties.length === 0 ? (
                            <p className="mono" style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>
                                {selectedEvent
                                    ? `No JSON properties recorded on "${selectedEvent}" yet. Pass an object as the second argument to iris.track().`
                                    : "Select an event from the table to inspect its properties."}
                            </p>
                        ) : (
                            properties.map((prop) => (
                                <div key={prop.key}>
                                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                                        <strong className="mono" style={{ fontSize: 12.5 }}>{prop.key}</strong>
                                        <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>{prop.total.toLocaleString()} events</span>
                                    </div>
                                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                                        {prop.values.slice(0, 6).map((v) => (
                                            <div key={v.value} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 90px 56px", gap: 10, alignItems: "center" }}>
                                                <div>
                                                    <div className="mono" style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.value}</div>
                                                    <div className="row-bar-track" style={{ marginTop: 3 }}>
                                                        <div className="row-bar-fill" style={{ width: `${Math.max(4, v.share)}%` }} />
                                                    </div>
                                                </div>
                                                <div className="mono tabular" style={{ textAlign: "right", fontSize: 12 }}>{v.count.toLocaleString()}</div>
                                                <div className="mono tabular" style={{ textAlign: "right", fontSize: 12, color: "var(--text-muted)" }}>{v.share}%</div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>

            {/* Verified SDK Snippet */}
            <section className="card">
                <div className="card-header">
                    <div>
                        <h3>SDK Quick Reference</h3>
                        <p className="card-subtitle">Verified named export + autocapture config</p>
                    </div>
                    <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                            navigator.clipboard?.writeText(sdkSnippet);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1600);
                        }}
                    >
                        <Icon name={copied ? "check" : "copy"} size={13} /> {copied ? "Copied ✓" : "Copy snippet"}
                    </button>
                </div>
                <div className="card-body">
                    <pre className="code-block">{sdkSnippet}</pre>
                </div>
            </section>
        </div>
    );
}
