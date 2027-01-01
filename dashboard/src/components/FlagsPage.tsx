import { useEffect, useState } from "react";
import { api, FeatureFlag, SiteStat } from "../api";
import { Icon } from "./Icon";

interface Props {
    site: SiteStat;
}

export function FlagsPage({ site }: Props) {
    const [flags, setFlags] = useState<FeatureFlag[]>([]);
    const [loading, setLoading] = useState(true);
    const [key, setKey] = useState("");
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [rollout, setRollout] = useState(100);
    const [pathsCSV, setPathsCSV] = useState("");
    const [evalDistinctId, setEvalDistinctId] = useState("visitor-demo-42");
    const [evalPath, setEvalPath] = useState("/pricing");
    const [evalResult, setEvalResult] = useState<Record<string, boolean> | null>(null);
    const [error, setError] = useState("");

    async function loadFlags() {
        setLoading(true);
        try {
            const list = await api.listFlags(site.site_id);
            setFlags(list ?? []);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load flags");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadFlags();
        setEvalResult(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [site.site_id]);

    async function handleCreate(e: React.FormEvent) {
        e.preventDefault();
        setError("");
        if (!key.trim()) return;
        const paths = pathsCSV.split(",").map((s) => s.trim()).filter(Boolean);
        try {
            await api.upsertFlag({
                site_id: site.site_id,
                key: key.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-"),
                name: name.trim() || key.trim(),
                description: description.trim(),
                enabled: true,
                rollout_percent: rollout,
                rules: paths.length ? { paths } : {},
            });
            setKey("");
            setName("");
            setDescription("");
            setRollout(100);
            setPathsCSV("");
            loadFlags();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save flag");
        }
    }

    async function toggleFlag(flag: FeatureFlag) {
        await api.upsertFlag({ ...flag, enabled: !flag.enabled });
        loadFlags();
    }

    async function updateRollout(flag: FeatureFlag, nextRollout: number) {
        await api.upsertFlag({ ...flag, rollout_percent: nextRollout });
        loadFlags();
    }

    async function deleteFlag(flagKey: string) {
        await api.deleteFlag(site.site_id, flagKey);
        loadFlags();
    }

    async function runEval(e: React.FormEvent) {
        e.preventDefault();
        const res = await api.evaluateFlags(site.site_id, evalDistinctId, evalPath);
        setEvalResult(res.flags);
    }

    return (
        <div className="page-stack">
            {error && <div className="error-banner">{error}</div>}

            <div className="grid-2">
                {/* Create Flag */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h2>Create Feature Flag</h2>
                            <p className="card-subtitle">Release a feature to some visitors first, and turn it off at any time</p>
                        </div>
                    </div>
                    <form className="card-body" onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <div className="grid-2">
                            <div>
                                <label className="field-label" htmlFor="flag-key">Flag Key</label>
                                <input id="flag-key" className="input mono" placeholder="new-pricing-v2" value={key} onChange={(e) => setKey(e.target.value)} required />
                            </div>
                            <div>
                                <label className="field-label" htmlFor="flag-name">Display Name</label>
                                <input id="flag-name" className="input" placeholder="New Pricing Table" value={name} onChange={(e) => setName(e.target.value)} />
                            </div>
                        </div>
                        <div>
                            <label className="field-label" htmlFor="flag-desc">Description</label>
                            <input id="flag-desc" className="input" placeholder="A/B test annual toggle on /pricing" value={description} onChange={(e) => setDescription(e.target.value)} />
                        </div>
                        <div className="grid-2">
                            <div>
                                <label className="field-label" htmlFor="flag-rollout">Rollout Percentage: {rollout}%</label>
                                <input id="flag-rollout" type="range" min={0} max={100} value={rollout} onChange={(e) => setRollout(Number(e.target.value))} style={{ width: "100%" }} />
                            </div>
                            <div>
                                <label className="field-label" htmlFor="flag-paths">Path Prefixes (optional)</label>
                                <input id="flag-paths" className="input mono" placeholder="/pricing, /checkout" value={pathsCSV} onChange={(e) => setPathsCSV(e.target.value)} />
                            </div>
                        </div>
                        <div>
                            <button type="submit" className="btn btn-primary">
                                <Icon name="plus" size={14} /> Create Flag
                            </button>
                        </div>
                    </form>
                </section>

                {/* Live Evaluator Sandbox */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Live Flag Evaluator</h3>
                            <p className="card-subtitle">Test GET /api/flags/evaluate for any visitor ID & route</p>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        <form onSubmit={runEval} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <input className="input mono" style={{ flex: 1, minWidth: 140 }} value={evalDistinctId} onChange={(e) => setEvalDistinctId(e.target.value)} placeholder="distinct_id" />
                            <input className="input mono" style={{ flex: 1, minWidth: 120 }} value={evalPath} onChange={(e) => setEvalPath(e.target.value)} placeholder="/pricing" />
                            <button type="submit" className="btn btn-secondary">Evaluate</button>
                        </form>
                        {evalResult ? (
                            <pre className="code-block">{JSON.stringify(evalResult, null, 2)}</pre>
                        ) : (
                            <pre className="code-block">{`// Browser / SDK usage:
const flags = await iris.loadFlags();
if (iris.isFeatureEnabled("new-pricing-v2")) {
  renderNewPricing();
}`}</pre>
                        )}
                    </div>
                </section>
            </div>

            {/* Flags List */}
            <section className="card">
                <div className="card-header">
                    <div>
                        <h3>Active Flags ({flags.length})</h3>
                        <p className="card-subtitle">Toggle or adjust rollout instantly — zero deploys required</p>
                    </div>
                </div>
                <div className="table-wrapper" tabIndex={0} role="region" aria-label="Feature flags table">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Enabled</th>
                                <th>Key & Name</th>
                                <th>Rollout</th>
                                <th>Path Targeting</th>
                                <th className="num" style={{ width: 84 }}>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {flags.map((flag) => (
                                <tr key={flag.key}>
                                    <td>
                                        <input
                                            type="checkbox"
                                            className="switch"
                                            checked={flag.enabled}
                                            aria-label={`Toggle ${flag.key}`}
                                            onChange={() => toggleFlag(flag)}
                                        />
                                    </td>
                                    <td>
                                        <div className="mono" style={{ fontWeight: 600 }}>{flag.key}</div>
                                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{flag.description || flag.name}</div>
                                    </td>
                                    <td>
                                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            <input
                                                type="range"
                                                min={0}
                                                max={100}
                                                step={5}
                                                value={flag.rollout_percent}
                                                aria-label={`Rollout for ${flag.key}`}
                                                onChange={(e) => updateRollout(flag, Number(e.target.value))}
                                            />
                                            <span className="mono tabular" style={{ minWidth: 38 }}>{flag.rollout_percent}%</span>
                                        </div>
                                    </td>
                                    <td className="mono" style={{ color: "var(--text-muted)" }}>
                                        {flag.rules?.paths?.length ? flag.rules.paths.join(", ") : "All paths"}
                                    </td>
                                    <td>
                                        <button type="button" className="icon-btn" style={{ width: 30, height: 30, color: "var(--danger)" }} aria-label={`Delete ${flag.key}`} onClick={() => deleteFlag(flag.key)}>
                                            <Icon name="trash" size={13} />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                            {!loading && flags.length === 0 && (
                                <tr>
                                    <td colSpan={5} style={{ padding: 28, textAlign: "center", color: "var(--text-muted)" }}>
                                        No feature flags yet. Create one above to roll out features safely from this single Go binary.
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
