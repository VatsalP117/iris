import { useEffect, useState } from "react";
import { SiteStat } from "../api";
import { DATE_PRESETS, PresetKey } from "../App";
import { Icon, IconName } from "./Icon";

export type DashboardView =
    | "dashboard"
    | "live"
    | "events"
    | "funnels"
    | "vitals"
    | "flags"
    | "errors"
    | "sql"
    | "sites";

interface Props {
    view: DashboardView;
    title: string;
    sites: SiteStat[];
    selectedSiteId: string;
    preset: PresetKey;
    loading: boolean;
    activeNow: number;
    onNavigate: (view: DashboardView) => void;
    onSiteChange: (siteId: string) => void;
    onPresetChange: (preset: PresetKey) => void;
    onRefresh: () => void;
    onOpenCommand: () => void;
    onOpenSettings: () => void;
    onToggleTheme: () => void;
    children: React.ReactNode;
}

const NAV_GROUPS: { label: string; items: { id: DashboardView; num: string; label: string; icon: IconName; liveDot?: boolean }[] }[] = [
    {
        label: "Analytics",
        items: [
            { id: "dashboard", num: "01", label: "Overview", icon: "dashboard" },
            { id: "live", num: "02", label: "Live Stream", icon: "radio", liveDot: true },
            { id: "events", num: "03", label: "Custom Events", icon: "activity" },
            { id: "funnels", num: "04", label: "Funnels", icon: "funnel" },
        ],
    },
    {
        label: "Product OS",
        items: [
            { id: "vitals", num: "05", label: "Web Vitals", icon: "speed" },
            { id: "flags", num: "06", label: "Feature Flags", icon: "flag" },
            { id: "errors", num: "07", label: "Error Tracking", icon: "alert" },
            { id: "sql", num: "08", label: "IrisQL", icon: "database" },
        ],
    },
    {
        label: "Workspace",
        items: [
            { id: "sites", num: "09", label: "Sites", icon: "globe" },
        ],
    },
];

export function DashboardShell({
    view,
    title,
    sites,
    selectedSiteId,
    preset,
    loading,
    activeNow,
    onNavigate,
    onSiteChange,
    onPresetChange,
    onRefresh,
    onOpenCommand,
    onOpenSettings,
    onToggleTheme,
    children,
}: Props) {
    const [drawerOpen, setDrawerOpen] = useState(false);

    useEffect(() => {
        if (!drawerOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setDrawerOpen(false);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [drawerOpen]);

    const showDateRange = view !== "flags" && view !== "sql" && view !== "live";

    return (
        <div className="app-shell">
            {drawerOpen && <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)} aria-hidden="true" />}

            <aside className={`sidebar ${drawerOpen ? "open" : ""}`} aria-label="Primary navigation">
                <div className="brand">
                    <span className="brand-mark" aria-hidden="true">
                        <span /><span /><span /><span /><span /><span />
                    </span>
                    <div>
                        <strong>Iris Analytics</strong>
                        <small>Product OS · 1 Binary</small>
                    </div>
                </div>

                <nav className="sidebar-nav">
                    {NAV_GROUPS.map((group) => (
                        <div key={group.label}>
                            <div className="nav-section-label">{group.label}</div>
                            {group.items.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={view === item.id ? "active" : ""}
                                    aria-current={view === item.id ? "page" : undefined}
                                    onClick={() => {
                                        onNavigate(item.id);
                                        setDrawerOpen(false);
                                    }}
                                >
                                    <b>{item.num}</b>
                                    <Icon name={item.icon} size={16} />
                                    <span>{item.label}</span>
                                    {item.liveDot && activeNow > 0 && <span className="nav-live-dot" title={`${activeNow} active now`} />}
                                </button>
                            ))}
                        </div>
                    ))}
                </nav>

                <div className="sidebar-footer">
                    <button type="button" className="sidebar-footer-btn" onClick={onOpenCommand}>
                        <Icon name="command" size={16} />
                        <span>Command</span>
                        <span className="kbd">⌘K</span>
                    </button>
                    <button type="button" className="sidebar-footer-btn" onClick={onToggleTheme}>
                        <Icon name="moon" size={16} />
                        <span>Toggle theme</span>
                        <span className="kbd">D</span>
                    </button>
                    <button type="button" className="sidebar-footer-btn" onClick={onOpenSettings}>
                        <Icon name="settings" size={16} />
                        <span>Settings & Status</span>
                    </button>
                </div>
            </aside>

            <div className="main-area">
                <header className="app-bar">
                    <div className="app-bar-left">
                        <button
                            type="button"
                            className="icon-btn menu-btn"
                            aria-label="Toggle navigation menu"
                            aria-expanded={drawerOpen}
                            onClick={() => setDrawerOpen((v) => !v)}
                        >
                            <Icon name="menu" size={18} />
                        </button>
                        <h1>{title}</h1>
                        {selectedSiteId && (
                            <button
                                type="button"
                                className="live-pill"
                                onClick={() => onNavigate("live")}
                                title="Open real-time event stream"
                            >
                                <span className="pulse-dot" />
                                <span className="tabular">{activeNow} online</span>
                            </button>
                        )}
                    </div>

                    <div className="app-bar-actions">
                        {sites.length > 0 && view !== "sites" && (
                            <label className="select-shell" aria-label="Select site">
                                <Icon name="globe" size={14} />
                                <select value={selectedSiteId} onChange={(e) => onSiteChange(e.target.value)}>
                                    {sites.map((site) => (
                                        <option key={site.site_id} value={site.site_id}>
                                            {site.domain || site.name || site.site_id}
                                        </option>
                                    ))}
                                </select>
                                <Icon name="chevron-down" size={14} />
                            </label>
                        )}

                        {showDateRange && (
                            <label className="select-shell" aria-label="Select date range">
                                <Icon name="calendar" size={14} />
                                <select value={preset} onChange={(e) => onPresetChange(e.target.value as PresetKey)}>
                                    {DATE_PRESETS.map((p) => (
                                        <option key={p.key} value={p.key}>
                                            {p.label}
                                        </option>
                                    ))}
                                </select>
                                <Icon name="chevron-down" size={14} />
                            </label>
                        )}

                        <button
                            type="button"
                            className="icon-btn"
                            aria-label="Refresh analytics"
                            title="Refresh (R)"
                            onClick={onRefresh}
                            disabled={loading}
                        >
                            <Icon name="refresh" size={16} />
                        </button>
                    </div>
                </header>

                <main className="page-canvas">{children}</main>
            </div>
        </div>
    );
}
