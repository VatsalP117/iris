import { useEffect, useState } from "react";
import { LiveEvent, SiteStat } from "../api";
import { Icon } from "./Icon";

interface Props {
    site: SiteStat;
    activeNow: number;
    events: LiveEvent[];
    connected: boolean;
}

export function LivePage({ site, activeNow, events, connected }: Props) {
    const [paused, setPaused] = useState(false);
    const [snapshot, setSnapshot] = useState<LiveEvent[]>(events);
    const [filter, setFilter] = useState("");

    useEffect(() => {
        if (!paused) setSnapshot(events);
    }, [events, paused]);

    const visible = snapshot.filter((e) => {
        const q = filter.trim().toLowerCase();
        if (!q) return true;
        return e.event_name.toLowerCase().includes(q) || e.pathname.toLowerCase().includes(q) || (e.referrer ?? "").toLowerCase().includes(q);
    });

    return (
        <div className="page-stack">
            <section className="metric-grid metric-grid-3">
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Active Visitors (5m)</span><span className="pulse-dot" /></div>
                    <strong>{activeNow.toLocaleString()}</strong>
                    <small>Live SSE connection: {connected ? "Connected" : "Reconnecting…"}</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Buffered Live Events</span><Icon name="radio" size={14} /></div>
                    <strong>{snapshot.length}</strong>
                    <small>Real-time stream for {site.domain || site.site_id}</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Stream Status</span><Icon name="activity" size={14} /></div>
                    <strong>{paused ? "Paused" : "Streaming"}</strong>
                    <small>Zero polling · Server-Sent Events (/api/live)</small>
                </article>
            </section>

            <section className="card">
                <div className="card-header">
                    <div>
                        <h2>Real-Time Event Feed</h2>
                        <p className="card-subtitle">Incoming pageviews, custom events, Web Vitals, and exceptions as they land in SQLite</p>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                        <input
                            type="search"
                            className="input"
                            style={{ width: 220 }}
                            placeholder="Filter event or path…"
                            value={filter}
                            onChange={(e) => setFilter(e.target.value)}
                        />
                        <button type="button" className="btn btn-secondary" onClick={() => setPaused((p) => !p)}>
                            {paused ? "Resume" : "Pause"}
                        </button>
                    </div>
                </div>
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Live event stream">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Time</th>
                                <th>Event</th>
                                <th>Path</th>
                                <th>Referrer</th>
                                <th>Device</th>
                                <th>Visitor</th>
                            </tr>
                        </thead>
                        <tbody>
                            {visible.map((ev) => (
                                <tr key={ev.id + ev.timestamp}>
                                    <td className="mono tabular" style={{ color: "var(--text-muted)" }}>
                                        {new Date(ev.timestamp).toLocaleTimeString()}
                                    </td>
                                    <td>
                                        <span className={ev.event_name === "$exception" ? "badge badge-poor" : ev.event_name.startsWith("$") ? "badge badge-muted" : "badge badge-primary"}>
                                            {ev.event_name}
                                        </span>
                                    </td>
                                    <td className="mono">{ev.pathname}</td>
                                    <td className="mono" style={{ color: "var(--text-muted)" }}>{ev.referrer || "direct"}</td>
                                    <td className="mono">{ev.device}</td>
                                    <td className="mono" style={{ color: "var(--text-muted)" }}>{ev.visitor_hash || "—"}</td>
                                </tr>
                            ))}
                            {visible.length === 0 && (
                                <tr>
                                    <td colSpan={6} style={{ padding: 36, textAlign: "center", color: "var(--text-muted)" }}>
                                        Waiting for live events on <strong>{site.domain || site.site_id}</strong>… Open your site or send a test event to watch it appear instantaneously.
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
