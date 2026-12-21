import { IrisConfig, EventPayload, BatchConfig } from "./config";
import { API_ENDPOINTS, API_REQUEST_CONSTANTS } from "./constants";
import { isBrowser } from "./storage";

const BATCH_DEFAULTS = {
  maxSize: 10,
  flushInterval: 5000,
  flushOnLeave: true,
} as const;

const MAX_BACKEND_BATCH_SIZE = 50;
const MAX_OFFLINE_QUEUE = 100;
const MAX_DELIVERY_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 120;
const STALLED_REQUEST_MS = 450;
const RETRYABLE_STATUS_CODES = new Set([408, 429, 502, 503, 504]);

export class Transport {
  private queue: EventPayload[] = [];
  private offlineQueue: EventPayload[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private batchConfig: Required<BatchConfig> | null = null;
  private host: string;
  private listenersAttached = false;

  constructor(private config: IrisConfig) {
    this.host = (config.host || "").replace(/\/+$/, "");
    if (config.batching) {
      this.batchConfig = {
        ...BATCH_DEFAULTS,
        ...config.batching,
        maxSize: Math.min(MAX_BACKEND_BATCH_SIZE, Math.max(1, config.batching.maxSize ?? BATCH_DEFAULTS.maxSize)),
      };
    }
  }

  start() {
    if (!isBrowser()) return;
    if (this.batchConfig && !this.timer) {
      this.timer = setInterval(() => this.flush(), this.batchConfig.flushInterval);
    }
    if (!this.listenersAttached) {
      this.listenersAttached = true;
      window.addEventListener("online", this.handleOnline);
      if (this.batchConfig?.flushOnLeave) {
        document.addEventListener("visibilitychange", this.handleVisibilityChange);
        window.addEventListener("pagehide", this.handlePageHide);
      }
    }
  }

  send(payload: EventPayload) {
    if (!isBrowser()) return;
    if (this.batchConfig) {
      this.queue.push(payload);
      if (this.config.debug) console.log("Iris: Event queued", payload, `(${this.queue.length}/${this.batchConfig.maxSize})`);
      if (this.queue.length >= this.batchConfig.maxSize) {
        this.flush();
      }
    } else {
      this.sendImmediate(payload);
    }
  }

  flush(useBeacon = false) {
    if (!isBrowser() || this.queue.length === 0) return;

    const allEvents = this.queue.splice(0);
    const url = `${this.host}/${API_ENDPOINTS.BATCH_EVENTS}`;

    // Always chunk to backend maxBatchSize (50) so bursts never trigger HTTP 413.
    for (let i = 0; i < allEvents.length; i += MAX_BACKEND_BATCH_SIZE) {
      const chunk = allEvents.slice(i, i + MAX_BACKEND_BATCH_SIZE);
      const body = JSON.stringify(chunk);

      if (this.config.debug) console.log(`Iris: Flushing ${chunk.length} events`);

      if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        // text/plain avoids CORS preflight latency during unload while server decodes JSON body.
        const blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
        const queued = navigator.sendBeacon(url, blob);
        if (!queued) {
          void this.sendWithFetch(url, body, chunk, "Iris: Batch flush failed", true);
        }
      } else {
        void this.sendWithFetch(url, body, chunk, "Iris: Batch flush failed", useBeacon);
      }
    }
  }

  destroy() {
    this.flush(true);

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    if (this.listenersAttached && isBrowser()) {
      this.listenersAttached = false;
      window.removeEventListener("online", this.handleOnline);
      if (this.batchConfig?.flushOnLeave) {
        document.removeEventListener("visibilitychange", this.handleVisibilityChange);
        window.removeEventListener("pagehide", this.handlePageHide);
      }
    }
  }

  private sendImmediate(payload: EventPayload) {
    const url = `${this.host}/${API_ENDPOINTS.SINGLE_EVENT}`;
    const body = JSON.stringify(payload);
    void this.sendWithFetch(url, body, [payload], "Iris: Failed to send", false);
    if (this.config.debug) console.log("Iris: Event Sent", payload);
  }

  private enqueueOffline(events: EventPayload[]) {
    for (const ev of events) {
      if (this.offlineQueue.length >= MAX_OFFLINE_QUEUE) this.offlineQueue.shift();
      this.offlineQueue.push(ev);
    }
  }

  private async sendWithFetch(
    url: string,
    body: string,
    events: EventPayload[],
    errorMessage: string,
    keepalive: boolean,
  ) {
    for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt++) {
      const requestStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      try {
        const response = await fetch(url, {
          method: API_REQUEST_CONSTANTS.METHODS.POST,
          body,
          keepalive,
          headers: { [API_REQUEST_CONSTANTS.HEADERS.CONTENT_TYPE]: API_REQUEST_CONSTANTS.CONTENT_TYPES.JSON },
        });
        if (!RETRYABLE_STATUS_CODES.has(response.status) || attempt === MAX_DELIVERY_ATTEMPTS) {
          return;
        }
      } catch (err) {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        const requestWasStalled = now - requestStartedAt >= STALLED_REQUEST_MS;
        const offline = typeof navigator !== "undefined" && !navigator.onLine;
        if (attempt === MAX_DELIVERY_ATTEMPTS) {
          if (offline) this.enqueueOffline(events);
          if (this.config.debug) console.error(errorMessage, err);
          return;
        }
        if (!offline && !requestWasStalled) {
          if (this.config.debug) console.error(errorMessage, err);
          return;
        }
      }
      const delay = BASE_RETRY_DELAY_MS * attempt;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  private handleOnline = () => {
    if (this.offlineQueue.length === 0) return;
    const toRetry = this.offlineQueue.splice(0);
    this.queue.push(...toRetry);
    this.flush(false);
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      this.flush(true);
    }
  };

  private handlePageHide = () => {
    this.flush(true);
  };
}
