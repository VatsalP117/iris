// Centralized API client for Iris Analytics v3 (Product OS in a Single Binary).

const BASE = "";

export interface QueryFilter {
    page?: string;
    referrer?: string;
    device?: string;
    granularity?: "day" | "hour";
    compare?: boolean;
}

export interface StatsResult {
    pageviews: number;
    unique_visitors: number;
    sessions: number;
    bounce_rate: number;
    avg_duration_sec: number;
    views_per_session: number;
}

export interface StatsChange {
    pageviews: number;
    unique_visitors: number;
    sessions: number;
    bounce_rate?: number;
    avg_duration_sec?: number;
}

export interface SiteTrendResult {
    current: StatsResult;
    previous: StatsResult;
    change: StatsChange;
}

export interface PageStat {
    url: string;
    pageviews: number;
}

export interface ReferrerStat {
    referrer: string;
    visitors: number;
}

export interface VitalStat {
    name: string;
    value: number;
}

export interface VitalDistribution {
    name: string;
    total: number;
    good: number;
    needs_improvement: number;
    poor: number;
}

export interface PagePerformanceStat {
    url: string;
    lcp: number | null;
    inp: number | null;
    cls: number | null;
    traffic: number;
}

export interface PerformanceScore {
    score: number;
    rating: "good" | "needs-improvement" | "poor" | "unknown";
    metric_scores: Record<string, number>;
    sample_size: number;
}

export interface CustomEventSummary {
    total_events: number;
    unique_users: number;
    conversion_rate: number;
    change_percent: number;
}

export interface CustomEventStat {
    event_name: string;
    total_count: number;
    unique_users: number;
    change_percent: number;
}

export interface CustomEventsResult {
    summary: CustomEventSummary;
    events: CustomEventStat[];
}

export interface CustomEventTimeSeriesBucket {
    date: string;
    count: number;
}

export interface PropertyValueStat {
    value: string;
    count: number;
    unique_users: number;
    share: number;
}

export interface PropertyBreakdown {
    key: string;
    total: number;
    values: PropertyValueStat[];
}

export interface DeviceStat {
    device: string;
    count: number;
}

export interface SiteStat {
    site_id: string;
    name: string;
    domain: string;
    domains: string[];
    timezone: string;
    retention_days: number;
}

export interface SiteSummaryStat extends SiteStat {
    trends: SiteTrendResult;
    sparkline: number[];
    vitals_summary: Record<string, string>;
    active_now: number;
}

export interface TimeSeriesBucket {
    date: string;
    pageviews: number;
    uniqueVisitors?: number;
    sessions?: number;
}

export interface Annotation {
    id: number;
    site_id: string;
    label: string;
    description?: string;
    category: string;
    occurred_at: string;
}

export interface OverviewResult {
    trends: SiteTrendResult;
    timeseries: TimeSeriesBucket[];
    previous_timeseries?: TimeSeriesBucket[];
    pages: PageStat[];
    entry_pages: PageStat[];
    exit_pages: PageStat[];
    referrers: ReferrerStat[];
    devices: DeviceStat[];
    annotations: Annotation[];
    active_now: number;
    granularity: "day" | "hour";
}

export interface FunnelStep {
    type: "pageview" | "event";
    match: string;
    label?: string;
}

export interface FunnelStepResult {
    index: number;
    label: string;
    type: string;
    match: string;
    count: number;
    conversion_rate: number;
    step_conversion: number;
    drop_off_count: number;
    median_seconds_to: number;
}

export interface FunnelResult {
    steps: FunnelStepResult[];
    overall_conversion: number;
    window_minutes: number;
}

export interface SavedFunnel {
    id: number;
    site_id: string;
    name: string;
    steps: FunnelStep[];
    window_minutes: number;
    created_at: string;
    updated_at: string;
}

export interface FeatureFlagRules {
    paths?: string[];
    allow_ids?: string[];
    deny_ids?: string[];
}

export interface FeatureFlag {
    site_id: string;
    key: string;
    name: string;
    description: string;
    enabled: boolean;
    rollout_percent: number;
    rules: FeatureFlagRules;
    updated_at?: string;
}

export interface ErrorGroup {
    fingerprint: string;
    message: string;
    error_type: string;
    top_url: string;
    stack_sample?: string;
    occurrences: number;
    unique_users: number;
    first_seen: string;
    last_seen: string;
}

export interface SQLQueryResult {
    columns: string[];
    rows: unknown[][];
    row_count: number;
    truncated: boolean;
    duration_ms: number;
}

export interface SystemStatus {
    database: string;
    projection_last_seq: number;
    projection_version: number;
    event_last_seq: number;
    projection_lag: number;
}

export interface LiveEvent {
    id: string;
    site_id: string;
    event_name: string;
    pathname: string;
    referrer?: string;
    device: string;
    timestamp: string;
    visitor_hash?: string;
}

const ADMIN_TOKEN_KEY = "iris-admin-token";

export function getStoredAdminToken(): string {
    try {
        return localStorage.getItem(ADMIN_TOKEN_KEY) ?? "";
    } catch {
        return "";
    }
}

export function setStoredAdminToken(token: string) {
    try {
        if (token.trim()) localStorage.setItem(ADMIN_TOKEN_KEY, token.trim());
        else localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
        // ignore storage errors
    }
}

function buildParams(siteId: string, from: string, to: string, filter?: QueryFilter) {
    const p = new URLSearchParams({ site_id: siteId });
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (filter?.page) p.set("page", filter.page);
    if (filter?.referrer) p.set("referrer", filter.referrer);
    if (filter?.device) p.set("device", filter.device);
    if (filter?.granularity) p.set("granularity", filter.granularity);
    if (filter?.compare) p.set("compare", "1");
    return p.toString();
}

export class UnauthorizedError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    const token = getStoredAdminToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(BASE + path, { ...init, headers });
    if (!res.ok) {
        const text = (await res.text()).trim();
        if (res.status === 401) throw new UnauthorizedError(text);
        throw new Error(text || `${path} → HTTP ${res.status}`);
    }
    if (res.status === 204) return undefined as T;
    return res.json();
}

export const api = {
    overview: (siteId: string, from: string, to: string, filter?: QueryFilter, signal?: AbortSignal) =>
        request<OverviewResult>(`/api/overview?${buildParams(siteId, from, to, filter)}`, { signal }),

    sites: (signal?: AbortSignal) =>
        request<SiteStat[]>(`/api/sites`, { signal }),

    sitesSummary: (from: string, to: string, signal?: AbortSignal) => {
        const p = new URLSearchParams();
        if (from) p.set("from", from);
        if (to) p.set("to", to);
        return request<SiteSummaryStat[]>(`/api/sites/summary?${p}`, { signal });
    },

    createSite: (site: { site_id: string; name: string; timezone: string; retention_days: number; domains: string[] }) =>
        request<SiteStat>(`/api/sites`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(site),
        }),

    deleteSite: (siteId: string) =>
        request<void>(`/api/sites?site_id=${encodeURIComponent(siteId)}`, {
            method: "DELETE",
        }),

    vitals: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<VitalStat[]>(`/api/vitals?${buildParams(siteId, from, to)}`, { signal }),

    vitalDistributions: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<VitalDistribution[]>(`/api/vitals/distribution?${buildParams(siteId, from, to)}`, { signal }),

    pagePerformance: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<PagePerformanceStat[]>(`/api/vitals/pages?${buildParams(siteId, from, to)}`, { signal }),

    performanceScore: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<PerformanceScore>(`/api/vitals/score?${buildParams(siteId, from, to)}`, { signal }),

    customEvents: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<CustomEventsResult>(`/api/custom-events?${buildParams(siteId, from, to)}`, { signal }),

    customEventTimeseries: (siteId: string, eventName: string, from: string, to: string, signal?: AbortSignal) => {
        const params = new URLSearchParams(buildParams(siteId, from, to));
        params.set("event_name", eventName);
        return request<CustomEventTimeSeriesBucket[]>(`/api/custom-events/timeseries?${params}`, { signal });
    },

    customEventProperties: (siteId: string, eventName: string, from: string, to: string, signal?: AbortSignal) => {
        const params = new URLSearchParams(buildParams(siteId, from, to));
        params.set("event_name", eventName);
        return request<PropertyBreakdown[]>(`/api/custom-events/properties?${params}`, { signal });
    },

    queryFunnel: (payload: { site_id: string; from: string; to: string; steps: FunnelStep[]; window_minutes: number }) =>
        request<FunnelResult>(`/api/funnels/query`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        }),

    listFunnels: (siteId: string, signal?: AbortSignal) =>
        request<SavedFunnel[]>(`/api/funnels?site_id=${encodeURIComponent(siteId)}`, { signal }),

    saveFunnel: (payload: { site_id: string; name: string; steps: FunnelStep[]; window_minutes: number }) =>
        request<SavedFunnel>(`/api/funnels`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        }),

    deleteFunnel: (siteId: string, id: number) =>
        request<void>(`/api/funnels?site_id=${encodeURIComponent(siteId)}&id=${id}`, { method: "DELETE" }),

    listFlags: (siteId: string, signal?: AbortSignal) =>
        request<FeatureFlag[]>(`/api/flags?site_id=${encodeURIComponent(siteId)}`, { signal }),

    upsertFlag: (flag: FeatureFlag) =>
        request<FeatureFlag>(`/api/flags`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(flag),
        }),

    deleteFlag: (siteId: string, key: string) =>
        request<void>(`/api/flags?site_id=${encodeURIComponent(siteId)}&key=${encodeURIComponent(key)}`, { method: "DELETE" }),

    evaluateFlags: (siteId: string, distinctId: string, pathname: string) => {
        const p = new URLSearchParams({ site_id: siteId, distinct_id: distinctId, pathname });
        return request<{ site_id: string; flags: Record<string, boolean> }>(`/api/flags/evaluate?${p}`);
    },

    createAnnotation: (payload: { site_id: string; label: string; description?: string; category: string; occurred_at?: string }) =>
        request<Annotation>(`/api/annotations`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
        }),

    deleteAnnotation: (siteId: string, id: number) =>
        request<void>(`/api/annotations?site_id=${encodeURIComponent(siteId)}&id=${id}`, { method: "DELETE" }),

    errors: (siteId: string, from: string, to: string, signal?: AbortSignal) =>
        request<ErrorGroup[]>(`/api/errors?${buildParams(siteId, from, to)}`, { signal }),

    executeSQL: (query: string, maxRows = 250) =>
        request<SQLQueryResult>(`/api/sql`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, max_rows: maxRows }),
        }),

    config: () => request<{ public_demo: boolean }>(`/api/config`),

    status: (signal?: AbortSignal) =>
        request<SystemStatus>(`/api/status`, { signal }),
};
