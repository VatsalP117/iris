import { useEffect, useRef, useState } from "react";
import { api, SiteSummaryStat } from "../api";
import { Icon } from "./Icon";

interface Props {
    summaries: SiteSummaryStat[];
    selectedSiteId: string;
    loading: boolean;
    onOpenSite: (siteId: string) => void;
    onSitesChanged: () => void;
    onOpenSettings: () => void;
}

function vitalBadgeClass(status: string): string {
    if (status === "good") return "badge badge-good";
    if (status === "needs-improvement") return "badge badge-warn";
    if (status === "poor") return "badge badge-poor";
    return "badge badge-muted";
}

function vitalLabel(status: string): string {
    if (status === "good") return "Good";
    if (status === "needs-improvement") return "Monitor";
    if (status === "poor") return "Poor";
    return "No data";
}

export function SitesPage({
    summaries,
    selectedSiteId,
    loading,
    onOpenSite,
    onSitesChanged,
    onOpenSettings,
}: Props) {
    const [search, setSearch] = useState("");
    const [createOpen, setCreateOpen] = useState(false);
    const [snippetSite, setSnippetSite] = useState<SiteSummaryStat | null>(null);
    const [verifiedEvent, setVerifiedEvent] = useState<{ name: string; path: string } | null>(null);
    const [testSending, setTestSending] = useState(false);
    const [testError, setTestError] = useState("");
    const [copiedKey, setCopiedKey] = useState("");
    const [siteId, setSiteId] = useState("");
    const [name, setName] = useState("");
    const [domains, setDomains] = useState("");
    const [timezone, setTimezone] = useState("UTC");
    const [retentionDays, setRetentionDays] = useState(365);
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);

    const createDialogRef = useRef<HTMLDialogElement>(null);
    const snippetDialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const el = createDialogRef.current;
        if (!el) return;
        if (createOpen && !el.open) el.showModal();
        else if (!createOpen && el.open) el.close();
    }, [createOpen]);

    useEffect(() => {
        const el = snippetDialogRef.current;
        if (!el) return;
        if (snippetSite && !el.open) el.showModal();
        else if (!snippetSite && el.open) el.close();
    }, [snippetSite]);

    // Live SSE listener inside Setup modal to confirm first event arrives in real time.
    useEffect(() => {
        if (!snippetSite) {
            setVerifiedEvent(null);
            setTestError("");
            return;
        }
        setVerifiedEvent(null);
        setTestError("");
        const es = new EventSource(`/api/live?site_id=${encodeURIComponent(snippetSite.site_id)}`);
        es.addEventListener("event", (e) => {
            try {
                const payload = JSON.parse((e as MessageEvent).data);
                if (payload?.event) {
                    setVerifiedEvent({ name: payload.event.event_name, path: payload.event.pathname });
                }
            } catch {
                // ignore
            }
        });
        return () => es.close();
    }, [snippetSite]);

    async function sendTestEvent(site: SiteSummaryStat) {
        setTestSending(true);
        setTestError("");
        try {
            const pageHost = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "localhost";
            const allowed = (site.domains ?? []).map((d) => d.toLowerCase());
            const targetHost = allowed.includes(pageHost)
                ? pageHost
                : site.domain || site.domains?.[0] || pageHost;
            const proto = targetHost === "localhost" || targetHost === "127.0.0.1" ? "http" : "https";
            const res = await fetch("/api/event", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    id: `verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    n: "$pageview",
                    u: `${proto}://${targetHost}/iris-verify`,
                    d: targetHost,
                    w: window.innerWidth || 1440,
                    s: site.site_id,
                    sid: "verify-session",
                    vid: "verify-visitor",
                    v: 1,
                    sv: "2.0.0",
                }),
            });
            if (!res.ok) {
                const msg = (await res.text()).trim() || `HTTP ${res.status}`;
                if (res.status === 403 && !allowed.includes(pageHost)) {
                    throw new Error(`Add "${pageHost}" to this site's allowed domains to send a browser test event from this host, or open your site directly.`);
                }
                throw new Error(msg);
            }
            onSitesChanged();
        } catch (err) {
            setTestError(err instanceof Error ? err.message : "Test event failed");
        } finally {
            setTestSending(false);
        }
    }

    const filtered = summaries.filter((s) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
            s.site_id.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q) ||
            s.domain.toLowerCase().includes(q) ||
            (s.domains ?? []).some((d) => d.toLowerCase().includes(q))
        );
    });

    async function handleCreateSite(e: React.FormEvent) {
        e.preventDefault();
        setFormError("");
        setSaving(true);
        try {
            const domainList = domains.split(/[,\s]+/).map((d) => d.trim()).filter(Boolean);
            await api.createSite({
                site_id: siteId.trim(),
                name: name.trim() || siteId.trim(),
                timezone: timezone.trim() || "UTC",
                retention_days: Number(retentionDays) || 365,
                domains: domainList,
            });
            setCreateOpen(false);
            setSiteId("");
            setName("");
            setDomains("");
            onSitesChanged();
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to create site");
        } finally {
            setSaving(false);
        }
    }

    async function handleDelete(id: string) {
        if (!window.confirm(`Delete site "${id}" and all of its stored events? This cannot be undone.`)) return;
        try {
            await api.deleteSite(id);
            onSitesChanged();
        } catch (err) {
            alert(err instanceof Error ? err.message : "Delete failed. Set Admin Token in Settings first.");
        }
    }

    function copyText(key: string, text: string) {
        navigator.clipboard?.writeText(text).then(() => {
            setCopiedKey(key);
            setTimeout(() => setCopiedKey(""), 1600);
        });
    }

    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";

    return (
        <div className="page-stack">
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "center" }}>
                <input
                    type="search"
                    className="input"
                    style={{ maxWidth: 320 }}
                    placeholder="Filter sites or domains…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
                <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" className="btn btn-secondary" onClick={onOpenSettings}>
                        Admin Token
                    </button>
                    <button type="button" className="btn btn-primary" onClick={() => { setFormError(""); setCreateOpen(true); }}>
                        <Icon name="plus" size={15} /> Register Site
                    </button>
                </div>
            </div>

            {loading && summaries.length === 0 ? (
                <div className="grid-2">
                    <div className="skeleton" style={{ height: 220 }} />
                    <div className="skeleton" style={{ height: 220 }} />
                </div>
            ) : (
                <div className="grid-2">
                    {filtered.map((site) => {
                        const maxSpark = Math.max(1, ...(site.sparkline ?? [1]));
                        return (
                            <article
                                key={site.site_id}
                                className="card"
                                style={{
                                    padding: 20,
                                    borderColor: site.site_id === selectedSiteId ? "var(--primary)" : undefined,
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: 16,
                                }}
                            >
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                                    <div>
                                        <h3 style={{ margin: 0, fontSize: 19 }}>{site.domain || site.name || site.site_id}</h3>
                                        <div className="mono" style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                                            {site.site_id} · {site.timezone} · {site.retention_days}d retention
                                        </div>
                                    </div>
                                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                                        {site.active_now > 0 && <span className="badge badge-good">{site.active_now} online</span>}
                                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSnippetSite(site)}>
                                            <Icon name="code" size={13} /> Setup
                                        </button>
                                        <button
                                            type="button"
                                            className="icon-btn"
                                            style={{ width: 30, height: 30, color: "var(--danger)" }}
                                            title="Delete site"
                                            aria-label={`Delete ${site.site_id}`}
                                            onClick={() => handleDelete(site.site_id)}
                                        >
                                            <Icon name="trash" size={13} />
                                        </button>
                                    </div>
                                </div>

                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: 12, alignItems: "end" }}>
                                    <div>
                                        <div className="field-label">Pageviews</div>
                                        <div className="tabular" style={{ fontSize: 26, fontWeight: 600 }}>
                                            {site.trends.current.pageviews.toLocaleString()}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="field-label">Visitors</div>
                                        <div className="tabular" style={{ fontSize: 26, fontWeight: 600 }}>
                                            {site.trends.current.unique_visitors.toLocaleString()}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="field-label" style={{ textAlign: "right" }}>7d pulse</div>
                                        <div className="spark-bars" aria-label="7-day pageview sparkline">
                                            {(site.sparkline ?? [0, 0, 0, 0, 0, 0, 0]).map((val, idx) => (
                                                <span key={idx} style={{ height: `${Math.max(10, (val / maxSpark) * 100)}%` }} title={`${val} views`} />
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* Real per-site Core Web Vitals health */}
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", paddingTop: 10, borderTop: "1px solid var(--outline)", justifyContent: "space-between" }}>
                                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                        {(["LCP", "INP", "CLS"] as const).map((m) => (
                                            <span key={m} className={vitalBadgeClass(site.vitals_summary?.[m] ?? "unknown")}>
                                                {m}: {vitalLabel(site.vitals_summary?.[m] ?? "unknown")}
                                            </span>
                                        ))}
                                    </div>
                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenSite(site.site_id)}>
                                        Open analytics →
                                    </button>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}

            {/* Create Site Modal */}
            <dialog
                ref={createDialogRef}
                className="iris-dialog"
                aria-labelledby="create-site-title"
                {...({ closedby: "any" } as Record<string, string>)}
                onClose={() => setCreateOpen(false)}
                onClick={(e) => { if (e.target === createDialogRef.current) setCreateOpen(false); }}
            >
                <div className="dialog-head">
                    <h1 id="create-site-title">Register New Site</h1>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCreateOpen(false)}>Cancel</button>
                </div>
                <form onSubmit={handleCreateSite}>
                    <div className="dialog-body">
                        {formError && <div className="error-banner">{formError}</div>}
                        <div>
                            <label className="field-label" htmlFor="new-site-id">Site ID</label>
                            <input id="new-site-id" className="input mono" placeholder="my-saas" value={siteId} onChange={(e) => setSiteId(e.target.value)} required autoFocus />
                        </div>
                        <div>
                            <label className="field-label" htmlFor="new-site-name">Display Name</label>
                            <input id="new-site-name" className="input" placeholder="My SaaS" value={name} onChange={(e) => setName(e.target.value)} />
                        </div>
                        <div>
                            <label className="field-label" htmlFor="new-site-domains">Allowed Hostnames (comma-separated)</label>
                            <input id="new-site-domains" className="input mono" placeholder="example.com, www.example.com, localhost" value={domains} onChange={(e) => setDomains(e.target.value)} required />
                        </div>
                        <div className="grid-2">
                            <div>
                                <label className="field-label" htmlFor="new-site-tz">Timezone (IANA)</label>
                                <input id="new-site-tz" className="input mono" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
                            </div>
                            <div>
                                <label className="field-label" htmlFor="new-site-ret">Retention (days)</label>
                                <input id="new-site-ret" type="number" min={1} max={3650} className="input mono" value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value))} />
                            </div>
                        </div>
                    </div>
                    <div className="dialog-foot">
                        <button type="button" className="btn btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Registering…" : "Register Site"}</button>
                    </div>
                </form>
            </dialog>

            {/* Setup Snippet Modal */}
            <dialog
                ref={snippetDialogRef}
                className="iris-dialog"
                aria-labelledby="snippet-title"
                {...({ closedby: "any" } as Record<string, string>)}
                onClose={() => setSnippetSite(null)}
                onClick={(e) => { if (e.target === snippetDialogRef.current) setSnippetSite(null); }}
            >
                {snippetSite && (
                    <>
                        <div className="dialog-head">
                            <h1 id="snippet-title">Install Iris on {snippetSite.domain || snippetSite.site_id}</h1>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSnippetSite(null)}>Done</button>
                        </div>
                        <div className="dialog-body">
                            <div className="card" style={{ padding: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", background: verifiedEvent ? "var(--success-soft)" : "var(--surface-low)" }}>
                                <div className="mono" style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
                                    <span className="pulse-dot" style={{ background: verifiedEvent ? "var(--success)" : "var(--primary)" }} />
                                    {verifiedEvent ? (
                                        <strong style={{ color: "var(--success)" }}>Event received: {verifiedEvent.name} on {verifiedEvent.path}</strong>
                                    ) : (
                                        <span>Listening for first event on <strong>{snippetSite.domain || snippetSite.site_id}</strong>…</span>
                                    )}
                                </div>
                                <button type="button" className="btn btn-secondary btn-sm" disabled={testSending} onClick={() => sendTestEvent(snippetSite)}>
                                    {testSending ? "Sending…" : "Send test event"}
                                </button>
                            </div>
                            {testError && <div className="error-banner">{testError}</div>}
                            <div>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                                    <span className="field-label" style={{ margin: 0 }}>Option 1: Drop-in Script Tag (Zero Bundler)</span>
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => copyText("script", `<script defer src="${origin}/t.js" data-site="${snippetSite.site_id}"></script>`)}
                                    >
                                        {copiedKey === "script" ? "Copied ✓" : "Copy"}
                                    </button>
                                </div>
                                <pre className="code-block">{`<script defer src="${origin}/t.js" data-site="${snippetSite.site_id}"></script>`}</pre>
                            </div>
                            <div>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                                    <span className="field-label" style={{ margin: 0 }}>Option 2: TypeScript / React / Next.js SDK</span>
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => copyText("npm", `import { Iris } from "iris-analytics";\n\nconst iris = new Iris({\n  host: "${origin}",\n  siteId: "${snippetSite.site_id}",\n  autocapture: { pageviews: true, webvitals: true, errors: true },\n});\niris.start();`)}
                                    >
                                        {copiedKey === "npm" ? "Copied ✓" : "Copy"}
                                    </button>
                                </div>
                                <pre className="code-block">{`npm install iris-analytics

import { Iris } from "iris-analytics";

const iris = new Iris({
  host: "${origin}",
  siteId: "${snippetSite.site_id}",
  autocapture: { pageviews: true, webvitals: true, errors: true },
});
iris.start();`}</pre>
                            </div>
                        </div>
                    </>
                )}
            </dialog>
        </div>
    );
}
