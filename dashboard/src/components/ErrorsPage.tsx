import { useEffect, useState } from "react";
import { api, ErrorGroup, SiteStat } from "../api";
import { DateWindow } from "../App";
import { Icon } from "./Icon";

interface Props {
    site: SiteStat;
    dateWindow: DateWindow;
}

export function ErrorsPage({ site, dateWindow }: Props) {
    const [groups, setGroups] = useState<ErrorGroup[]>([]);
    const [loading, setLoading] = useState(true);
    const [expanded, setExpanded] = useState<string>("");
    const [copied, setCopied] = useState("");

    useEffect(() => {
        const ctrl = new AbortController();
        setLoading(true);
        api.errors(site.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal)
            .then((res) => setGroups(res ?? []))
            .catch((e) => { if (e?.name !== "AbortError") console.error(e); })
            .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
        return () => ctrl.abort();
    }, [dateWindow.queryFrom, dateWindow.queryTo, site.site_id]);

    const totalOccurrences = groups.reduce((acc, g) => acc + g.occurrences, 0);

    function copyAgentPrompt(g: ErrorGroup) {
        const text = `Fix frontend exception "${g.error_type}: ${g.message}" occurring ${g.occurrences} times (${g.unique_users} users) on route "${g.top_url}".\nStack sample:\n${g.stack_sample || "(no stack captured)"}`;
        navigator.clipboard?.writeText(text);
        setCopied(g.fingerprint);
        setTimeout(() => setCopied(""), 1600);
    }

    return (
        <div className="page-stack">
            <section className="metric-grid metric-grid-3">
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Exception Groups</span><Icon name="alert" size={14} /></div>
                    <strong>{loading ? "—" : groups.length}</strong>
                    <small>Distinct error fingerprints</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>Total Occurrences</span><Icon name="activity" size={14} /></div>
                    <strong>{loading ? "—" : totalOccurrences.toLocaleString()}</strong>
                    <small>Captured via $exception events</small>
                </article>
                <article className="metric-card">
                    <div className="metric-card-heading"><span>SDK Capture</span><Icon name="code" size={14} /></div>
                    <strong style={{ fontSize: 18 }}>autocapture.errors</strong>
                    <small>Enable errors: true in Iris SDK</small>
                </article>
            </section>

            <section className="card">
                <div className="card-header">
                    <div>
                        <h2>Frontend Exceptions</h2>
                        <p className="card-subtitle">Click a row to inspect stack sample or copy a fix prompt for your coding agent</p>
                    </div>
                </div>
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Frontend error groups">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Exception</th>
                                <th>Top Route</th>
                                <th className="num">Count</th>
                                <th className="num">Users</th>
                                <th>Last Seen</th>
                                <th style={{ width: 150 }}>AI Fix</th>
                            </tr>
                        </thead>
                        <tbody>
                            {groups.map((g) => (
                                <>
                                    <tr key={g.fingerprint} className="clickable" onClick={() => setExpanded(expanded === g.fingerprint ? "" : g.fingerprint)}>
                                        <td>
                                            <span className="badge badge-poor" style={{ marginRight: 8 }}>{g.error_type}</span>
                                            <span className="mono">{g.message}</span>
                                        </td>
                                        <td className="mono">{g.top_url}</td>
                                        <td className="num">{g.occurrences.toLocaleString()}</td>
                                        <td className="num">{g.unique_users.toLocaleString()}</td>
                                        <td className="mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                                            {new Date(g.last_seen).toLocaleString()}
                                        </td>
                                        <td onClick={(e) => e.stopPropagation()}>
                                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyAgentPrompt(g)}>
                                                <Icon name={copied === g.fingerprint ? "check" : "copy"} size={12} />
                                                {copied === g.fingerprint ? "Copied ✓" : "AI Fix Prompt"}
                                            </button>
                                        </td>
                                    </tr>
                                    {expanded === g.fingerprint && (
                                        <tr key={g.fingerprint + "-stack"}>
                                            <td colSpan={6} style={{ background: "var(--surface-low)" }}>
                                                <pre className="code-block">{g.stack_sample || "No stack trace provided on this exception event."}</pre>
                                            </td>
                                        </tr>
                                    )}
                                </>
                            ))}
                            {!loading && groups.length === 0 && (
                                <tr>
                                    <td colSpan={6} style={{ padding: 32, textAlign: "center", color: "var(--text-muted)" }}>
                                        Zero frontend exceptions recorded in this window. Enable <code>autocapture: &#123; errors: true &#125;</code> to catch uncaught errors and unhandled promise rejections.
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
