import { useEffect, useState } from "react";
import { api, FunnelResult, FunnelStep, SavedFunnel, SiteStat } from "../api";
import { DateWindow } from "../App";
import { Icon } from "./Icon";

interface Props {
    site: SiteStat;
    dateWindow: DateWindow;
}

const DEFAULT_STEPS: FunnelStep[] = [
    { type: "pageview", match: "/", label: "Landing Page" },
    { type: "pageview", match: "/pricing", label: "Pricing Page" },
    { type: "event", match: "signup_clicked", label: "Signup Clicked" },
];

export function FunnelsPage({ site, dateWindow }: Props) {
    const [steps, setSteps] = useState<FunnelStep[]>(DEFAULT_STEPS);
    const [windowMinutes, setWindowMinutes] = useState(30);
    const [result, setResult] = useState<FunnelResult | null>(null);
    const [saved, setSaved] = useState<SavedFunnel[]>([]);
    const [saveName, setSaveName] = useState("");
    const [running, setRunning] = useState(false);
    const [error, setError] = useState("");

    async function loadSaved() {
        try {
            const list = await api.listFunnels(site.site_id);
            setSaved(list ?? []);
        } catch {
            // ignore
        }
    }

    async function runFunnel(nextSteps = steps, nextWindow = windowMinutes) {
        setError("");
        setRunning(true);
        try {
            const res = await api.queryFunnel({
                site_id: site.site_id,
                from: dateWindow.queryFrom,
                to: dateWindow.queryTo,
                steps: nextSteps,
                window_minutes: nextWindow,
            });
            setResult(res);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to evaluate funnel");
        } finally {
            setRunning(false);
        }
    }

    useEffect(() => {
        loadSaved();
        runFunnel();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [site.site_id, dateWindow.queryFrom, dateWindow.queryTo]);

    function updateStep(index: number, patch: Partial<FunnelStep>) {
        setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    }

    async function handleSave() {
        if (!saveName.trim()) return;
        try {
            await api.saveFunnel({
                site_id: site.site_id,
                name: saveName.trim(),
                steps,
                window_minutes: windowMinutes,
            });
            setSaveName("");
            loadSaved();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to save funnel");
        }
    }

    async function handleDeleteSaved(id: number) {
        await api.deleteFunnel(site.site_id, id);
        loadSaved();
    }

    return (
        <div className="page-stack">
            {error && <div className="error-banner">{error}</div>}

            <div className="grid-2" style={{ gridTemplateColumns: "minmax(0, 1.3fr) minmax(260px, 0.7fr)" }}>
                {/* Funnel Builder */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h2>Multi-Step Funnel Builder</h2>
                            <p className="card-subtitle">Ordered conversion & drop-off computed directly over raw SQLite events</p>
                        </div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <label className="select-shell" aria-label="Conversion window">
                                <select value={windowMinutes} onChange={(e) => setWindowMinutes(Number(e.target.value))}>
                                    <option value={15}>15 min window</option>
                                    <option value={30}>30 min window</option>
                                    <option value={60}>1 hour window</option>
                                    <option value={1440}>24 hour window</option>
                                    <option value={10080}>7 day window</option>
                                </select>
                            </label>
                            <button type="button" className="btn btn-primary" disabled={running} onClick={() => runFunnel()}>
                                {running ? "Running…" : "Run Funnel"}
                            </button>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                        {steps.map((step, idx) => (
                            <div key={idx} style={{ display: "grid", gridTemplateColumns: "34px 120px minmax(0, 1fr) minmax(0, 1fr) 34px", gap: 8, alignItems: "center" }}>
                                <span className="badge badge-primary" style={{ justifyContent: "center" }}>{idx + 1}</span>
                                <select
                                    className="input mono"
                                    value={step.type}
                                    onChange={(e) => updateStep(idx, { type: e.target.value as "pageview" | "event" })}
                                >
                                    <option value="pageview">Pageview</option>
                                    <option value="event">Event</option>
                                </select>
                                <input
                                    className="input mono"
                                    placeholder={step.type === "pageview" ? "/pricing" : "signup_clicked"}
                                    value={step.match}
                                    onChange={(e) => updateStep(idx, { match: e.target.value })}
                                />
                                <input
                                    className="input"
                                    placeholder="Step label"
                                    value={step.label ?? ""}
                                    onChange={(e) => updateStep(idx, { label: e.target.value })}
                                />
                                <button
                                    type="button"
                                    className="icon-btn"
                                    style={{ width: 32, height: 32 }}
                                    disabled={steps.length <= 2}
                                    aria-label={`Remove step ${idx + 1}`}
                                    onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                                >
                                    <Icon name="x" size={13} />
                                </button>
                            </div>
                        ))}
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6, justifyContent: "space-between" }}>
                            <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={steps.length >= 10}
                                onClick={() => setSteps((prev) => [...prev, { type: "event", match: "", label: `Step ${prev.length + 1}` }])}
                            >
                                <Icon name="plus" size={13} /> Add step
                            </button>
                            <div style={{ display: "flex", gap: 6 }}>
                                <input
                                    className="input"
                                    style={{ width: 190, height: 30, padding: "4px 8px" }}
                                    placeholder="Save funnel as…"
                                    value={saveName}
                                    onChange={(e) => setSaveName(e.target.value)}
                                />
                                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSave}>Save</button>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Saved Funnels */}
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h3>Saved Funnels</h3>
                            <p className="card-subtitle">Click to load & evaluate</p>
                        </div>
                    </div>
                    <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {saved.length === 0 ? (
                            <p className="mono" style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>
                                No saved funnels yet. Build a sequence on the left and save it for one-click reuse.
                            </p>
                        ) : (
                            saved.map((f) => (
                                <div key={f.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 10px", border: "1px solid var(--outline)", borderRadius: 3 }}>
                                    <button
                                        type="button"
                                        style={{ textAlign: "left", flex: 1 }}
                                        onClick={() => {
                                            setSteps(f.steps);
                                            setWindowMinutes(f.window_minutes);
                                            runFunnel(f.steps, f.window_minutes);
                                        }}
                                    >
                                        <strong>{f.name}</strong>
                                        <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                                            {f.steps.length} steps · {f.window_minutes}m window
                                        </div>
                                    </button>
                                    <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} aria-label={`Delete ${f.name}`} onClick={() => handleDeleteSaved(f.id)}>
                                        <Icon name="trash" size={12} />
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>

            {/* Funnel Results Visualization */}
            {result && (
                <section className="card">
                    <div className="card-header">
                        <div>
                            <h2>Conversion Breakdown</h2>
                            <p className="card-subtitle">Overall end-to-end conversion within {result.window_minutes} min window</p>
                        </div>
                        <span className="badge badge-primary" style={{ fontSize: 14, padding: "5px 12px" }}>
                            {result.overall_conversion.toFixed(1)}% overall
                        </span>
                    </div>
                    <div className="card-body">
                        {result.steps.map((step) => (
                            <div key={step.index} className="funnel-step-row">
                                <div>
                                    <div style={{ fontWeight: 600 }}>{step.index + 1}. {step.label}</div>
                                    <div className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                        {step.type}: {step.match}
                                    </div>
                                </div>
                                <div className="funnel-bar-bg">
                                    <div
                                        className="funnel-bar-fill tabular"
                                        style={{ width: `${Math.max(step.count > 0 ? 8 : 0, step.conversion_rate)}%` }}
                                    >
                                        {step.count.toLocaleString()} ({step.conversion_rate.toFixed(1)}%)
                                    </div>
                                </div>
                                <div className="mono tabular" style={{ fontSize: 12, textAlign: "right" }}>
                                    {step.index === 0 ? (
                                        <span style={{ color: "var(--text-muted)" }}>Entry cohort</span>
                                    ) : (
                                        <>
                                            <div><strong>{step.step_conversion.toFixed(1)}%</strong> from prev</div>
                                            <div style={{ color: "var(--text-muted)", fontSize: 11 }}>
                                                -{step.drop_off_count} drop · {step.median_seconds_to}s median
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    );
}
