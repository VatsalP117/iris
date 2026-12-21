import { useMemo, useState } from "react";
import { Annotation } from "../api";

export interface ChartPoint {
    date: string;
    label: string;
    pageviews: number;
    visitors: number;
    sessions: number;
    prevPageviews?: number;
    prevVisitors?: number;
}

interface Props {
    data: ChartPoint[];
    showVisitors?: boolean;
    showPageviews?: boolean;
    showSessions?: boolean;
    showCompare?: boolean;
    annotations?: Annotation[];
    height?: number;
    singleSeriesLabel?: string;
}

export function SparkAreaChart({
    data,
    showVisitors = true,
    showPageviews = true,
    showSessions = false,
    showCompare = false,
    annotations = [],
    height = 290,
    singleSeriesLabel,
}: Props) {
    const [hoverIdx, setHoverIdx] = useState<number | null>(null);

    const width = 920;
    const pad = { top: 20, right: 20, bottom: 34, left: 46 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    const maxVal = useMemo(() => {
        let m = 1;
        for (const pt of data) {
            if (showPageviews && pt.pageviews > m) m = pt.pageviews;
            if (showVisitors && pt.visitors > m) m = pt.visitors;
            if (showSessions && pt.sessions > m) m = pt.sessions;
            if (showCompare && pt.prevPageviews && pt.prevPageviews > m) m = pt.prevPageviews;
        }
        return Math.ceil(m * 1.15);
    }, [data, showCompare, showPageviews, showSessions, showVisitors]);

    const xAt = (i: number) =>
        data.length <= 1 ? pad.left + innerW / 2 : pad.left + (i / (data.length - 1)) * innerW;
    const yAt = (v: number) => pad.top + innerH - (v / maxVal) * innerH;

    const buildPath = (getter: (p: ChartPoint) => number) => {
        if (data.length === 0) return "";
        return data.map((p, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(getter(p)).toFixed(1)}`).join(" ");
    };

    const buildArea = (getter: (p: ChartPoint) => number) => {
        if (data.length === 0) return "";
        const line = buildPath(getter);
        const lastX = xAt(data.length - 1).toFixed(1);
        const firstX = xAt(0).toFixed(1);
        const baseY = (pad.top + innerH).toFixed(1);
        return `${line} L${lastX},${baseY} L${firstX},${baseY} Z`;
    };

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));
    const xStep = Math.max(1, Math.ceil(data.length / 7));

    const annotationMarkers = useMemo(() => {
        if (!annotations.length || !data.length) return [];
        const byDay = new Map<string, number>();
        data.forEach((d, idx) => byDay.set(d.date.slice(0, 10), idx));
        return annotations
            .map((a) => {
                const idx = byDay.get(a.occurred_at.slice(0, 10));
                return idx !== undefined ? { annotation: a, idx } : null;
            })
            .filter((x): x is { annotation: Annotation; idx: number } => x !== null);
    }, [annotations, data]);

    const active = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;

    if (data.length === 0) {
        return (
            <div style={{ height, display: "grid", placeItems: "center", color: "var(--text-muted)" }} className="mono">
                No time-series data in this window.
            </div>
        );
    }

    return (
        <div
            className="chart-wrap"
            onMouseLeave={() => setHoverIdx(null)}
        >
            <svg
                role="img"
                aria-label="Analytics time-series chart"
                viewBox={`0 0 ${width} ${height}`}
                style={{ width: "100%", height: "auto", display: "block" }}
            >
                <defs>
                    <linearGradient id="iris-pv-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id="iris-uv-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--success)" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="var(--success)" stopOpacity="0.01" />
                    </linearGradient>
                </defs>

                {/* Horizontal Grid & Y Labels */}
                {yTicks.map((tick, i) => {
                    const y = yAt(tick);
                    return (
                        <g key={i}>
                            <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="var(--outline)" strokeDasharray={i === 0 ? undefined : "3 3"} />
                            <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)" fontFamily="var(--font-mono)">
                                {tick >= 1000 ? `${(tick / 1000).toFixed(1)}k` : tick}
                            </text>
                        </g>
                    );
                })}

                {/* X Labels */}
                {data.map((pt, i) =>
                    i % xStep === 0 || i === data.length - 1 ? (
                        <text key={pt.date} x={xAt(i)} y={height - 10} textAnchor="middle" fontSize="11" fill="var(--text-muted)" fontFamily="var(--font-mono)">
                            {pt.label}
                        </text>
                    ) : null
                )}

                {/* Deploy Annotation Markers */}
                {annotationMarkers.map(({ annotation, idx }) => {
                    const x = xAt(idx);
                    const text = annotation.label.length > 16 ? annotation.label.slice(0, 15) + "…" : annotation.label;
                    const badgeW = Math.max(58, Math.round(text.length * 6.4 + 14));
                    const clampedX = Math.max(pad.left + badgeW / 2, Math.min(width - pad.right - badgeW / 2, x));
                    return (
                        <g key={annotation.id}>
                            <line x1={x} x2={x} y1={pad.top} y2={pad.top + innerH} stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="4 3" />
                            <rect x={clampedX - badgeW / 2} y={2} width={badgeW} height="17" rx="2" fill="var(--warning-soft)" stroke="var(--warning)" strokeWidth="0.9" />
                            <text x={clampedX} y={13.5} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="var(--warning)" fontFamily="var(--font-mono)">
                                {text}
                            </text>
                        </g>
                    );
                })}

                {/* Previous Period Comparison Line */}
                {showCompare && (
                    <path
                        d={buildPath((p) => p.prevPageviews ?? 0)}
                        fill="none"
                        stroke="var(--text-muted)"
                        strokeWidth="1.5"
                        strokeDasharray="5 4"
                        opacity="0.7"
                    />
                )}

                {/* Pageviews Area + Line */}
                {showPageviews && (
                    <>
                        <path d={buildArea((p) => p.pageviews)} fill="url(#iris-pv-grad)" />
                        <path d={buildPath((p) => p.pageviews)} fill="none" stroke="var(--primary)" strokeWidth="2.8" />
                    </>
                )}

                {/* Visitors Area + Line (dashed overlay when overlapping so both series remain distinct) */}
                {showVisitors && (
                    <>
                        <path d={buildArea((p) => p.visitors)} fill="url(#iris-uv-grad)" />
                        <path
                            d={buildPath((p) => p.visitors)}
                            fill="none"
                            stroke="var(--success)"
                            strokeWidth="2"
                            strokeDasharray={showPageviews && data.every((p) => p.pageviews === p.visitors) ? "6 4" : undefined}
                        />
                    </>
                )}

                {/* Sessions Line */}
                {showSessions && (
                    <path d={buildPath((p) => p.sessions)} fill="none" stroke="var(--warning)" strokeWidth="1.8" strokeDasharray="3 2" />
                )}

                {/* Hover Crosshair + Dots */}
                {hoverIdx !== null && active && (
                    <g>
                        <line x1={xAt(hoverIdx)} x2={xAt(hoverIdx)} y1={pad.top} y2={pad.top + innerH} stroke="var(--outline-strong)" strokeWidth="1" />
                        {showPageviews && <circle cx={xAt(hoverIdx)} cy={yAt(active.pageviews)} r="4.5" fill="var(--primary)" stroke="var(--surface)" strokeWidth="2" />}
                        {showVisitors && <circle cx={xAt(hoverIdx)} cy={yAt(active.visitors)} r="4" fill="var(--success)" stroke="var(--surface)" strokeWidth="2" />}
                        {showSessions && <circle cx={xAt(hoverIdx)} cy={yAt(active.sessions)} r="3.5" fill="var(--warning)" stroke="var(--surface)" strokeWidth="2" />}
                    </g>
                )}

                {/* Invisible Hit Rectangles */}
                {data.map((pt, i) => {
                    const step = data.length > 1 ? innerW / (data.length - 1) : innerW;
                    const x = Math.max(pad.left, xAt(i) - step / 2);
                    return (
                        <rect
                            key={pt.date}
                            x={x}
                            y={pad.top}
                            width={step}
                            height={innerH}
                            fill="transparent"
                            onMouseEnter={() => setHoverIdx(i)}
                        />
                    );
                })}
            </svg>

            {active && hoverIdx !== null && (
                <div
                    className="chart-tooltip tabular"
                    style={{
                        top: 12,
                        left: hoverIdx > data.length * 0.65 ? undefined : `${Math.min(72, (xAt(hoverIdx) / width) * 100 + 2)}%`,
                        right: hoverIdx > data.length * 0.65 ? `${Math.min(72, ((width - xAt(hoverIdx)) / width) * 100 + 2)}%` : undefined,
                    }}
                >
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>{active.date}</div>
                    {showPageviews && (
                        <div style={{ color: "var(--primary)" }}>
                            {singleSeriesLabel ?? "Pageviews"}: {active.pageviews.toLocaleString()}
                        </div>
                    )}
                    {showVisitors && (
                        <div style={{ color: "var(--success)" }}>Visitors: {active.visitors.toLocaleString()}</div>
                    )}
                    {showSessions && (
                        <div style={{ color: "var(--warning)" }}>Sessions: {active.sessions.toLocaleString()}</div>
                    )}
                    {showCompare && active.prevPageviews !== undefined && (
                        <div style={{ color: "var(--text-muted)", marginTop: 2 }}>
                            Prev period: {active.prevPageviews.toLocaleString()}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
