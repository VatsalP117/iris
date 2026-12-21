export interface AutocaptureConfig {
  pageviews?: boolean;
  webvitals?: boolean;
  clicks?: boolean;
  errors?: boolean;
  rageClicks?: boolean;
}

export interface BatchConfig {
  /** Max events to queue before flushing. Default: 10 (capped at 50 per request) */
  maxSize?: number;
  /** Flush interval in ms. Default: 5000 */
  flushInterval?: number;
  /** Flush remaining events on page hide / visibility change. Default: true */
  flushOnLeave?: boolean;
}

export interface IrisConfig {
  host: string;
  siteId: string;
  /** Must match the registered site's IANA timezone. Default: UTC */
  timezone?: string;
  /** Defaults to { pageviews: true }. Set false to disable all autocapture. */
  autocapture?: AutocaptureConfig | false;
  batching?: BatchConfig;
  debug?: boolean;
  /** Respect Do Not Track / Global Privacy Control signals. Default: false */
  respectDNT?: boolean;
  /** Skip tracking automated browsers (navigator.webdriver). Default: false */
  ignoreBots?: boolean;
}

export type EventPayload = {
  id: string;
  n: string;
  u: string;
  d: string;
  r: string | null;
  w: number;
  s: string;
  sid: string;
  vid: string;
  p?: Record<string, any>;
  ts: string;
  v: 1;
  sv: string;
};
