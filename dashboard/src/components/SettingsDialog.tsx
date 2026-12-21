import { useEffect, useRef, useState } from "react";
import { api, getStoredAdminToken, setStoredAdminToken, SystemStatus } from "../api";

export type ThemeChoice = "system" | "light" | "dark";

interface Props {
    open: boolean;
    theme: ThemeChoice;
    onThemeChange: (choice: ThemeChoice) => void;
    onClose: () => void;
}

export function SettingsDialog({ open, theme, onThemeChange, onClose }: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [token, setToken] = useState(getStoredAdminToken());
    const [saved, setSaved] = useState(false);
    const [mcpCopied, setMcpCopied] = useState(false);
    const [status, setStatus] = useState<SystemStatus | null>(null);

    useEffect(() => {
        const el = dialogRef.current;
        if (!el) return;
        if (open && !el.open) {
            setToken(getStoredAdminToken());
            setSaved(false);
            el.showModal();
            api.status().then(setStatus).catch(() => setStatus(null));
        } else if (!open && el.open) {
            el.close();
        }
    }, [open]);

    function handleSaveToken() {
        setStoredAdminToken(token);
        setSaved(true);
        setTimeout(() => setSaved(false), 1800);
    }

    return (
        <dialog
            ref={dialogRef}
            className="iris-dialog"
            aria-labelledby="settings-title"
            {...({ closedby: "any" } as Record<string, string>)}
            onClose={onClose}
            onClick={(e) => {
                if (e.target === dialogRef.current) onClose();
            }}
        >
            <div className="dialog-head">
                <h1 id="settings-title">Workspace Settings & Engine Status</h1>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
            </div>
            <div className="dialog-body">
                <div>
                    <span className="field-label">Color Theme</span>
                    <div className="tab-group">
                        {(["system", "light", "dark"] as ThemeChoice[]).map((choice) => (
                            <button
                                key={choice}
                                type="button"
                                className={`tab-btn ${theme === choice ? "active" : ""}`}
                                onClick={() => onThemeChange(choice)}
                            >
                                {choice === "system" ? "System" : choice === "light" ? "Editorial Light" : "Ink Dark"}
                            </button>
                        ))}
                    </div>
                </div>

                <div>
                    <label className="field-label" htmlFor="iris-admin-token-input">
                        Admin Bearer Token (for Site Create / Delete)
                    </label>
                    <div style={{ display: "flex", gap: 8 }}>
                        <input
                            id="iris-admin-token-input"
                            type="password"
                            className="input mono"
                            placeholder="Matches IRIS_ADMIN_TOKEN env var"
                            value={token}
                            onChange={(e) => setToken(e.target.value)}
                        />
                        <button type="button" className="btn btn-primary" onClick={handleSaveToken}>
                            {saved ? "Saved ✓" : "Save"}
                        </button>
                    </div>
                    <p className="card-subtitle" style={{ marginTop: 6 }}>
                        Stored locally in this browser only. Sent as Authorization: Bearer on site management requests.
                    </p>
                </div>

                <div className="card" style={{ padding: 14 }}>
                    <div className="field-label" style={{ marginBottom: 8 }}>SQLite Engine Telemetry (/api/status)</div>
                    {status ? (
                        <div className="mono tabular" style={{ fontSize: 12, display: "grid", gap: 4 }}>
                            <div>Database: <strong style={{ color: "var(--success)" }}>{status.database}</strong></div>
                            <div>Raw Event Seq: <strong>{status.event_last_seq.toLocaleString()}</strong></div>
                            <div>Projected Seq: <strong>{status.projection_last_seq.toLocaleString()}</strong> (v{status.projection_version})</div>
                            <div>Projection Lag: <strong>{status.projection_lag}</strong> events</div>
                        </div>
                    ) : (
                        <div className="mono" style={{ fontSize: 12, color: "var(--text-muted)" }}>Loading status…</div>
                    )}
                </div>

                <div className="card" style={{ padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                        <div className="field-label" style={{ margin: 0 }}>Remote MCP Config (Cursor / Claude / Antigravity)</div>
                        <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                                const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:8080";
                                const cfg = JSON.stringify({
                                    mcpServers: {
                                        iris: {
                                            url: `${origin}/mcp`,
                                            headers: { Authorization: `Bearer ${token.trim() || "<YOUR_ADMIN_TOKEN>"}` },
                                        },
                                    },
                                }, null, 2);
                                navigator.clipboard?.writeText(cfg);
                                setMcpCopied(true);
                                setTimeout(() => setMcpCopied(false), 1800);
                            }}
                        >
                            {mcpCopied ? "Copied ✓" : "Copy MCP JSON"}
                        </button>
                    </div>
                    <pre className="code-block" style={{ fontSize: 11 }}>{`{
  "mcpServers": {
    "iris": {
      "url": "${typeof window !== "undefined" ? window.location.origin : "http://localhost:8080"}/mcp",
      "headers": { "Authorization": "Bearer ${token.trim() ? "••••••••" : "<YOUR_ADMIN_TOKEN>"}" }
    }
  }
}`}</pre>
                </div>

                <div className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Shortcuts: <strong>⌘K</strong> Command Palette · <strong>D</strong> Theme · <strong>R</strong> Refresh · <strong>1–4</strong> Date Range
                </div>
            </div>
        </dialog>
    );
}
