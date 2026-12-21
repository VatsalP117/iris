import { useEffect, useMemo, useRef, useState } from "react";
import { SiteStat } from "../api";
import { PresetKey } from "../App";
import { DashboardView } from "./DashboardShell";

interface CommandItem {
    id: string;
    label: string;
    hint: string;
    run: () => void;
}

interface Props {
    open: boolean;
    sites: SiteStat[];
    onClose: () => void;
    onNavigate: (v: DashboardView) => void;
    onSiteChange: (id: string) => void;
    onPresetChange: (p: PresetKey) => void;
    onToggleTheme: () => void;
    onOpenSettings: () => void;
}

export function CommandPalette({
    open,
    sites,
    onClose,
    onNavigate,
    onSiteChange,
    onPresetChange,
    onToggleTheme,
    onOpenSettings,
}: Props) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [query, setQuery] = useState("");

    useEffect(() => {
        const el = dialogRef.current;
        if (!el) return;
        if (open && !el.open) {
            setQuery("");
            el.showModal();
        } else if (!open && el.open) {
            el.close();
        }
    }, [open]);

    const items = useMemo<CommandItem[]>(() => {
        const base: CommandItem[] = [
            { id: "nav-dashboard", label: "Go to Overview", hint: "01", run: () => onNavigate("dashboard") },
            { id: "nav-live", label: "Go to Live Stream", hint: "02", run: () => onNavigate("live") },
            { id: "nav-events", label: "Go to Custom Events", hint: "03", run: () => onNavigate("events") },
            { id: "nav-funnels", label: "Go to Funnels", hint: "04", run: () => onNavigate("funnels") },
            { id: "nav-vitals", label: "Go to Web Vitals", hint: "05", run: () => onNavigate("vitals") },
            { id: "nav-flags", label: "Go to Feature Flags", hint: "06", run: () => onNavigate("flags") },
            { id: "nav-errors", label: "Go to Error Tracking", hint: "07", run: () => onNavigate("errors") },
            { id: "nav-sql", label: "Go to IrisQL Explorer", hint: "08", run: () => onNavigate("sql") },
            { id: "nav-sites", label: "Go to Sites", hint: "09", run: () => onNavigate("sites") },
            { id: "range-24h", label: "Range: Last 24 Hours (Hourly)", hint: "1", run: () => onPresetChange("24h") },
            { id: "range-7d", label: "Range: Last 7 Days", hint: "2", run: () => onPresetChange("7d") },
            { id: "range-30d", label: "Range: Last 30 Days", hint: "3", run: () => onPresetChange("30d") },
            { id: "range-90d", label: "Range: Last 90 Days", hint: "4", run: () => onPresetChange("90d") },
            { id: "theme", label: "Toggle Light / Dark Theme", hint: "D", run: onToggleTheme },
            { id: "settings", label: "Open Settings & Server Status", hint: "Prefs", run: onOpenSettings },
        ];
        for (const s of sites) {
            base.push({
                id: `site-${s.site_id}`,
                label: `Switch site → ${s.domain || s.site_id}`,
                hint: s.site_id,
                run: () => onSiteChange(s.site_id),
            });
        }
        const q = query.trim().toLowerCase();
        return q ? base.filter((i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q)) : base;
    }, [onNavigate, onOpenSettings, onPresetChange, onSiteChange, onToggleTheme, query, sites]);

    return (
        <dialog
            ref={dialogRef}
            className="iris-dialog"
            aria-labelledby="cmd-title"
            {...({ closedby: "any" } as Record<string, string>)}
            onClose={onClose}
            onClick={(e) => {
                if (e.target === dialogRef.current) onClose();
            }}
        >
            <div className="dialog-head">
                <h1 id="cmd-title">Command Palette</h1>
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Esc</button>
            </div>
            <div className="dialog-body">
                <input
                    type="search"
                    className="input"
                    placeholder="Jump to view, site, or time range…"
                    value={query}
                    autoFocus
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && items[0]) {
                            items[0].run();
                            onClose();
                        }
                    }}
                />
                <div className="cmd-list">
                    {items.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            className="cmd-item"
                            onClick={() => {
                                item.run();
                                onClose();
                            }}
                        >
                            <span>{item.label}</span>
                            <span className="kbd">{item.hint}</span>
                        </button>
                    ))}
                    {items.length === 0 && (
                        <p className="mono" style={{ color: "var(--text-muted)", padding: 12 }}>No matching commands.</p>
                    )}
                </div>
            </div>
        </dialog>
    );
}
