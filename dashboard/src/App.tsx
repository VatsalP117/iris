import { useCallback, useEffect, useRef, useState } from "react";
import { format, subDays, subHours } from "date-fns";

import {
    api,
    getStoredAdminToken,
    LiveEvent,
    OverviewResult,
    PagePerformanceStat,
    PerformanceScore,
    QueryFilter,
    setStoredAdminToken,
    SiteStat,
    SiteSummaryStat,
    UnauthorizedError,
    VitalDistribution,
    VitalStat,
} from "./api";
import { CommandPalette } from "./components/CommandPalette";
import { DashboardShell, DashboardView } from "./components/DashboardShell";
import { ErrorsPage } from "./components/ErrorsPage";
import { EventsPage } from "./components/EventsPage";
import { FlagsPage } from "./components/FlagsPage";
import { FunnelsPage } from "./components/FunnelsPage";
import { LivePage } from "./components/LivePage";
import { OverviewPage } from "./components/OverviewPage";
import { SettingsDialog, ThemeChoice } from "./components/SettingsDialog";
import { SignIn } from "./components/SignIn";
import { SitesPage } from "./components/SitesPage";
import { SQLPage } from "./components/SQLPage";
import { VitalsPage } from "./components/VitalsPage";
import { openLiveStream } from "./liveStream";

export type PresetKey = "24h" | "7d" | "30d" | "90d";

interface DatePreset {
    key: PresetKey;
    label: string;
    unit: "hours" | "days";
    amount: number;
}

export interface DateWindow {
    from: Date;
    to: Date;
    queryFrom: string;
    queryTo: string;
}

export const DATE_PRESETS: DatePreset[] = [
    { key: "24h", label: "Last 24 Hours", unit: "hours", amount: 24 },
    { key: "7d", label: "Last 7 Days", unit: "days", amount: 7 },
    { key: "30d", label: "Last 30 Days", unit: "days", amount: 30 },
    { key: "90d", label: "Last 90 Days", unit: "days", amount: 90 },
];

const PAGE_TITLES: Record<DashboardView, string> = {
    dashboard: "Overview",
    live: "Live Stream",
    events: "Custom Events",
    funnels: "Funnels",
    vitals: "Web Vitals",
    flags: "Feature Flags",
    errors: "Error Tracking",
    sql: "IrisQL",
    sites: "Sites",
};

const VALID_VIEWS = new Set<DashboardView>(["dashboard", "live", "events", "funnels", "vitals", "flags", "errors", "sql", "sites"]);
const VALID_PRESETS = new Set<PresetKey>(["24h", "7d", "30d", "90d"]);

function readInitialURLState() {
    const params = new URLSearchParams(window.location.search);
    const setupToken = params.get("setup_token");
    if (setupToken) {
        setStoredAdminToken(setupToken);
        params.delete("setup_token");
        const cleanQs = params.toString();
        window.history.replaceState(null, "", cleanQs ? `${window.location.pathname}?${cleanQs}` : window.location.pathname);
    }
    const rawView = params.get("view") as DashboardView | null;
    const rawPreset = params.get("range") as PresetKey | null;
    return {
        setupCaptured: Boolean(setupToken),
        view: rawView && VALID_VIEWS.has(rawView) ? rawView : ("dashboard" as DashboardView),
        preset: rawPreset && VALID_PRESETS.has(rawPreset) ? rawPreset : ("30d" as PresetKey),
        siteId: params.get("site") ?? "",
        filter: {
            page: params.get("page") || undefined,
            referrer: params.get("referrer") || undefined,
            device: params.get("device") || undefined,
            compare: params.get("compare") === "1",
        } as QueryFilter,
    };
}

function buildWindow(preset: PresetKey): DateWindow {
    const config = DATE_PRESETS.find((item) => item.key === preset) ?? DATE_PRESETS[2];
    const to = new Date();
    const from = config.unit === "hours" ? subHours(to, config.amount) : subDays(to, config.amount);
    return {
        from,
        to,
        queryFrom: config.unit === "hours" ? format(from, "yyyy-MM-dd'T'HH:mm:ssxxx") : format(from, "yyyy-MM-dd"),
        queryTo: config.unit === "hours" ? format(to, "yyyy-MM-dd'T'HH:mm:ssxxx") : format(to, "yyyy-MM-dd"),
    };
}

function readStoredTheme(): ThemeChoice {
    try {
        const s = localStorage.getItem("iris-color-scheme");
        if (s === "light" || s === "dark") return s;
    } catch {
        // ignore
    }
    return "system";
}

function applyThemeChoice(choice: ThemeChoice) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
        meta.setAttribute("content", choice === "system" ? "light dark" : choice);
    }
    try {
        if (choice === "system") localStorage.removeItem("iris-color-scheme");
        else localStorage.setItem("iris-color-scheme", choice);
    } catch {
        // ignore
    }
}

export default function App() {
    const initial = readInitialURLState();
    const [view, setView] = useState<DashboardView>(initial.view);
    const [preset, setPreset] = useState<PresetKey>(initial.preset);
    const [dateWindow, setDateWindow] = useState<DateWindow>(() => buildWindow(initial.preset));
    const [filter, setFilter] = useState<QueryFilter>(initial.filter);

    const [sites, setSites] = useState<SiteStat[]>([]);
    const [sitesLoading, setSitesLoading] = useState(true);
    const [sitesError, setSitesError] = useState("");
    const [needsToken, setNeedsToken] = useState(false);
    const [publicDemo, setPublicDemo] = useState(false);
    const [selectedSite, setSelectedSite] = useState<SiteStat | null>(null);

    const [overview, setOverview] = useState<OverviewResult | null>(null);
    const [vitals, setVitals] = useState<VitalStat[]>([]);
    const [vitalDistributions, setVitalDistributions] = useState<VitalDistribution[]>([]);
    const [pagePerformance, setPagePerformance] = useState<PagePerformanceStat[]>([]);
    const [performanceScore, setPerformanceScore] = useState<PerformanceScore | null>(null);
    const [siteSummaries, setSiteSummaries] = useState<SiteSummaryStat[]>([]);

    const [loading, setLoading] = useState(false);
    const [dataError, setDataError] = useState("");
    const [theme, setTheme] = useState<ThemeChoice>(readStoredTheme);
    const [cmdOpen, setCmdOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [onboardDomain, setOnboardDomain] = useState("");
    const [onboardToken, setOnboardToken] = useState(getStoredAdminToken());
    const [onboardError, setOnboardError] = useState("");
    const [onboardSaving, setOnboardSaving] = useState(false);

    // Real-time SSE live state
    const [activeNow, setActiveNow] = useState(0);
    const [liveEvents, setLiveEvents] = useState<LiveEvent[]>([]);
    const [sseConnected, setSseConnected] = useState(false);

    const abortRef = useRef<AbortController | null>(null);
    const preferredSiteIdRef = useRef(initial.siteId);

    // Sync state to URL query params (shareable deep links + refresh persistence)
    useEffect(() => {
        const params = new URLSearchParams();
        if (view !== "dashboard") params.set("view", view);
        if (preset !== "30d") params.set("range", preset);
        if (selectedSite?.site_id) params.set("site", selectedSite.site_id);
        if (filter.page) params.set("page", filter.page);
        if (filter.referrer) params.set("referrer", filter.referrer);
        if (filter.device) params.set("device", filter.device);
        if (filter.compare) params.set("compare", "1");
        const qs = params.toString();
        const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
        window.history.replaceState(null, "", nextUrl);
    }, [filter, preset, selectedSite?.site_id, view]);

    // Sync cross-tab theme storage events
    useEffect(() => {
        const onStorage = (e: StorageEvent) => {
            if (e.key === "iris-color-scheme") {
                const next = readStoredTheme();
                setTheme(next);
                applyThemeChoice(next);
            }
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);

    const handleThemeChange = useCallback((choice: ThemeChoice) => {
        setTheme(choice);
        applyThemeChoice(choice);
    }, []);

    const toggleTheme = useCallback(() => {
        const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        const currentlyDark = theme === "dark" || (theme === "system" && systemDark);
        const targetDark = !currentlyDark;
        if (targetDark === systemDark) handleThemeChange("system");
        else handleThemeChange(targetDark ? "dark" : "light");
    }, [handleThemeChange, theme]);

    // Load sites list
    const loadSites = useCallback(async () => {
        setSitesLoading(true);
        setSitesError("");
        try {
            const items = (await api.sites()) ?? [];
            setSites(items);
            setNeedsToken(false);
            setSelectedSite((prev) => {
                const targetId = prev?.site_id || preferredSiteIdRef.current;
                return items.find((s) => s.site_id === targetId) ?? items[0] ?? null;
            });
        } catch (err) {
            if (err instanceof UnauthorizedError) {
                setNeedsToken(true);
                return;
            }
            setSitesError(err instanceof Error ? err.message : "Unable to reach Iris backend");
        } finally {
            setSitesLoading(false);
        }
    }, []);

    useEffect(() => {
        loadSites();
        api.config().then((config) => setPublicDemo(config.public_demo)).catch(() => setPublicDemo(false));
    }, [loadSites]);

    // Real-time SSE connection for selected site
    useEffect(() => {
        if (!selectedSite) return;
        const close = openLiveStream(selectedSite.site_id, {
            onConnectionChange: setSseConnected,
            onMessage: (type, payload) => {
                if (type === "init") {
                    setActiveNow(payload.active_now ?? 0);
                    setLiveEvents((payload.recent ?? []).slice().reverse());
                    return;
                }
                if (typeof payload.active_now === "number") setActiveNow(payload.active_now);
                if (type === "event" && payload.event) setLiveEvents((prev) => [payload.event, ...prev].slice(0, 60));
            },
        });
        return () => {
            close();
            setSseConnected(false);
        };
    }, [selectedSite]);

    // View-scoped fetching (1 request for Overview, 1 request for Sites — kills 11-request storm!)
    const fetchActiveView = useCallback(async () => {
        abortRef.current?.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        setDataError("");

        if (view === "sites") {
            setLoading(true);
            try {
                const res = await api.sitesSummary(dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal);
                setSiteSummaries(res ?? []);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                setDataError(err instanceof Error ? err.message : "Failed to load site summaries");
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
            return;
        }

        if (!selectedSite) return;

        if (view === "dashboard") {
            setLoading(true);
            try {
                const res = await api.overview(
                    selectedSite.site_id,
                    dateWindow.queryFrom,
                    dateWindow.queryTo,
                    { ...filter, granularity: preset === "24h" ? "hour" : "day" },
                    ctrl.signal,
                );
                setOverview(res);
                setActiveNow(res.active_now);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                setDataError(err instanceof Error ? err.message : "Failed to load overview");
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
            return;
        }

        if (view === "vitals") {
            setLoading(true);
            try {
                const results = await Promise.allSettled([
                    api.vitals(selectedSite.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
                    api.vitalDistributions(selectedSite.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
                    api.pagePerformance(selectedSite.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
                    api.performanceScore(selectedSite.site_id, dateWindow.queryFrom, dateWindow.queryTo, ctrl.signal),
                ]);
                if (results[0].status === "fulfilled") setVitals(results[0].value ?? []);
                if (results[1].status === "fulfilled") setVitalDistributions(results[1].value ?? []);
                if (results[2].status === "fulfilled") setPagePerformance(results[2].value ?? []);
                if (results[3].status === "fulfilled") setPerformanceScore(results[3].value);
            } catch (err) {
                if (err instanceof DOMException && err.name === "AbortError") return;
                setDataError(err instanceof Error ? err.message : "Failed to load Web Vitals");
            } finally {
                if (!ctrl.signal.aborted) setLoading(false);
            }
        }
    }, [dateWindow.queryFrom, dateWindow.queryTo, filter, preset, selectedSite, view]);

    useEffect(() => {
        fetchActiveView();
        return () => abortRef.current?.abort();
    }, [fetchActiveView]);

    const handlePreset = useCallback((nextPreset: PresetKey) => {
        setPreset(nextPreset);
        setDateWindow(buildWindow(nextPreset));
    }, []);

    // Global keyboard shortcuts (Cmd+K, D theme, R refresh, 1-4 date range)
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setCmdOpen((v) => !v);
                return;
            }
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;

            if (e.key.toLowerCase() === "d") toggleTheme();
            else if (e.key.toLowerCase() === "r") setDateWindow(buildWindow(preset));
            else if (e.key === "1") handlePreset("24h");
            else if (e.key === "2") handlePreset("7d");
            else if (e.key === "3") handlePreset("30d");
            else if (e.key === "4") handlePreset("90d");
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [handlePreset, preset, toggleTheme]);

    if (needsToken) {
        return <SignIn onSignIn={loadSites} />;
    }

    return (
        <DashboardShell
            view={view}
            title={PAGE_TITLES[view]}
            sites={sites}
            selectedSiteId={selectedSite?.site_id ?? ""}
            preset={preset}
            loading={loading}
            activeNow={activeNow}
            onNavigate={setView}
            onSiteChange={(id) => {
                const found = sites.find((s) => s.site_id === id) ?? null;
                setSelectedSite(found);
                setFilter({});
            }}
            onPresetChange={handlePreset}
            onRefresh={() => setDateWindow(buildWindow(preset))}
            onOpenCommand={() => setCmdOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            onToggleTheme={toggleTheme}
        >
            {(sitesError || dataError) && (
                <div className="error-banner" style={{ marginBottom: 16 }}>
                    <span>{sitesError || dataError}</span>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => (sitesError ? loadSites() : fetchActiveView())}>
                        Retry
                    </button>
                </div>
            )}

            {publicDemo && (
                <div className="card" style={{ padding: "10px 14px", marginBottom: 16, fontSize: 13.5 }}>
                    This is a demo with sample data. <a href="https://iris-analytics.site/docs#self-hosting">Install Iris</a> to use it on your own site.
                </div>
            )}

            {sitesLoading ? (
                <div className="page-stack">
                    <div className="skeleton" style={{ height: 120 }} />
                    <div className="skeleton" style={{ height: 280 }} />
                </div>
            ) : sites.length === 0 && view !== "sites" ? (
                <section className="empty-box" style={{ maxWidth: 680 }}>
                    <span className="badge badge-primary">60-Second Onboarding · Single Binary</span>
                    <h2>Register your first site.</h2>
                    <p>
                        One Go binary. One SQLite file. Zero cookies. Enter your domain below and Iris will immediately generate your drop-in <code>&lt;script&gt;</code> tag and start listening for your first event.
                    </p>
                    <form
                        onSubmit={async (e) => {
                            e.preventDefault();
                            setOnboardError("");
                            const cleanDomain = onboardDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
                            if (!cleanDomain) return;
                            const derivedId = cleanDomain.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "my-site";
                            if (onboardToken.trim()) setStoredAdminToken(onboardToken.trim());
                            setOnboardSaving(true);
                            try {
                                await api.createSite({
                                    site_id: derivedId,
                                    name: cleanDomain,
                                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
                                    retention_days: 365,
                                    domains: cleanDomain === "localhost" ? ["localhost"] : [cleanDomain, "localhost"],
                                });
                                await loadSites();
                                setView("sites");
                            } catch (err) {
                                setOnboardError(err instanceof Error ? err.message : "Failed to register site");
                            } finally {
                                setOnboardSaving(false);
                            }
                        }}
                        style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 20, maxWidth: 480 }}
                    >
                        {onboardError && <div className="error-banner">{onboardError}</div>}
                        <div>
                            <label className="field-label" htmlFor="onboard-domain">Website Domain</label>
                            <input
                                id="onboard-domain"
                                className="input mono"
                                placeholder="myapp.com (localhost is added automatically)"
                                value={onboardDomain}
                                onChange={(e) => setOnboardDomain(e.target.value)}
                                required
                            />
                        </div>
                        {!getStoredAdminToken() && (
                            <div>
                                <label className="field-label" htmlFor="onboard-token">Admin Token (printed in server logs on boot)</label>
                                <input
                                    id="onboard-token"
                                    type="password"
                                    className="input mono"
                                    placeholder="IRIS_ADMIN_TOKEN or iris_adm_..."
                                    value={onboardToken}
                                    onChange={(e) => setOnboardToken(e.target.value)}
                                />
                            </div>
                        )}
                        <div style={{ display: "flex", gap: 10 }}>
                            <button type="submit" className="btn btn-primary" disabled={onboardSaving}>
                                {onboardSaving ? "Creating…" : "Create Site & Get Snippet →"}
                            </button>
                            <button type="button" className="btn btn-secondary" onClick={() => setSettingsOpen(true)}>
                                Settings & MCP
                            </button>
                        </div>
                    </form>
                </section>
            ) : view === "sites" ? (
                <SitesPage
                    summaries={siteSummaries}
                    selectedSiteId={selectedSite?.site_id ?? ""}
                    loading={loading}
                    onOpenSite={(id) => {
                        const found = sites.find((s) => s.site_id === id) ?? null;
                        setSelectedSite(found);
                        setView("dashboard");
                    }}
                    onSitesChanged={() => {
                        loadSites();
                        fetchActiveView();
                    }}
                    onOpenSettings={() => setSettingsOpen(true)}
                />
            ) : selectedSite && view === "dashboard" ? (
                <OverviewPage
                    siteId={selectedSite.site_id}
                    overview={overview}
                    filter={filter}
                    loading={loading}
                    onFilterChange={setFilter}
                    onAnnotationCreated={fetchActiveView}
                />
            ) : selectedSite && view === "live" ? (
                <LivePage site={selectedSite} activeNow={activeNow} events={liveEvents} connected={sseConnected} />
            ) : selectedSite && view === "events" ? (
                <EventsPage site={selectedSite} dateWindow={dateWindow} />
            ) : selectedSite && view === "funnels" ? (
                <FunnelsPage site={selectedSite} dateWindow={dateWindow} />
            ) : selectedSite && view === "vitals" ? (
                <VitalsPage
                    vitals={vitals}
                    distributions={vitalDistributions}
                    pages={pagePerformance}
                    score={performanceScore}
                    loading={loading}
                />
            ) : selectedSite && view === "flags" ? (
                <FlagsPage site={selectedSite} />
            ) : selectedSite && view === "errors" ? (
                <ErrorsPage site={selectedSite} dateWindow={dateWindow} />
            ) : selectedSite && view === "sql" ? (
                <SQLPage site={selectedSite} />
            ) : null}

            <CommandPalette
                open={cmdOpen}
                sites={sites}
                onClose={() => setCmdOpen(false)}
                onNavigate={setView}
                onSiteChange={(id) => {
                    const found = sites.find((s) => s.site_id === id) ?? null;
                    setSelectedSite(found);
                }}
                onPresetChange={handlePreset}
                onToggleTheme={toggleTheme}
                onOpenSettings={() => setSettingsOpen(true)}
            />

            <SettingsDialog
                open={settingsOpen}
                theme={theme}
                onThemeChange={handleThemeChange}
                onClose={() => setSettingsOpen(false)}
            />
        </DashboardShell>
    );
}
