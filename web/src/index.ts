import { IrisConfig, AutocaptureConfig, BatchConfig, EventPayload } from "./config";
import { Transport } from "./transport";
import { initAutoCapture } from "./autocapture";
import { initErrorCapture } from "./errors";
import { initVitals } from "./vitals";
import { generateId, getVisitorIdentity, getSessionId, isBrowser } from "./storage";

declare const __IRIS_SDK_VERSION__: string | undefined;
const SDK_VERSION = typeof __IRIS_SDK_VERSION__ !== "undefined" ? __IRIS_SDK_VERSION__ : "1.2.0";

// Module-level state prevents multiple Iris instances from duplicating pageviews.
let pushStatePatched = false;
const pageviewInstances = new Set<Iris>();

export class Iris {
  private transport: Transport;
  private config: IrisConfig;
  private host: string;
  private isStarted = false;
  private vitalsRunId = 0;
  private originalPushState: typeof history.pushState | null = null;
  private originalReplaceState: typeof history.replaceState | null = null;
  private autocaptureCleanup: (() => void) | null = null;
  private errorCleanup: (() => void) | null = null;
  private flags: Record<string, boolean> = {};
  private reportedFlags = new Set<string>();
  private pendingVisitorEvents = new Map<
    Omit<EventPayload, "vid">,
    ReturnType<typeof getVisitorIdentity>
  >();

  constructor(config: IrisConfig) {
    this.config = {
      autocapture: { pageviews: true },
      debug: false,
      timezone: "UTC",
      respectDNT: false,
      ignoreBots: true,
      ...config,
    };
    this.host = (this.config.host || "").replace(/\/+$/, "");
    this.transport = new Transport(this.config);
  }

  private shouldSkipTracking(): boolean {
    if (!isBrowser()) return true;
    if (this.config.ignoreBots !== false && typeof navigator !== "undefined" && navigator.webdriver) {
      return true;
    }
    if (this.config.respectDNT && typeof navigator !== "undefined") {
      const gpc = (navigator as unknown as { globalPrivacyControl?: boolean }).globalPrivacyControl;
      if (navigator.doNotTrack === "1" || gpc === true) return true;
    }
    return false;
  }

  public start() {
    if (this.isStarted || !isBrowser()) return;
    this.isStarted = true;
    this.transport.start();
    const vitalsRunId = ++this.vitalsRunId;

    const ac = this.config.autocapture as AutocaptureConfig | false | undefined;

    if (ac && ac.pageviews === true) {
      pageviewInstances.add(this);
      if (!pushStatePatched) {
        this.trackPageview();
        this.enableHistoryPatch();
      }
    }
    if (ac && (ac.clicks === true || ac.rageClicks === true)) {
      this.autocaptureCleanup = initAutoCapture(this.track.bind(this), {
        clicks: ac.clicks === true,
        rageClicks: ac.rageClicks === true,
      });
    }
    if (ac && ac.errors === true) {
      this.errorCleanup = initErrorCapture(this.track.bind(this));
    }
    if (ac && ac.webvitals === true) {
      void initVitals((name, props) => {
        if (this.isStarted && this.vitalsRunId === vitalsRunId) {
          this.track(name, props);
        }
      }).catch((err) => {
        if (this.config.debug) {
          console.error("Iris: Failed to initialize Web Vitals", err);
        }
      });
    }
  }

  public track(name: string, props?: Record<string, any>) {
    if (this.shouldSkipTracking()) return;
    const visitorIdentity = getVisitorIdentity(this.config.siteId, this.config.timezone!);
    const payload: Omit<EventPayload, "vid"> = {
      id: generateId(),
      n: name,
      u: window.location.href,
      d: window.location.hostname,
      r: document.referrer || null,
      w: window.innerWidth,
      s: this.config.siteId,
      sid: getSessionId(this.config.siteId),
      p: props,
      ts: new Date().toISOString(),
      v: 1,
      sv: SDK_VERSION,
    };
    this.pendingVisitorEvents.set(payload, visitorIdentity);
    this.attachIdentityLifecycleListeners();
    void visitorIdentity.ready
      .then((vid) => {
        if (this.pendingVisitorEvents.delete(payload)) {
          this.transport.send({ ...payload, vid });
        }
        if (this.pendingVisitorEvents.size === 0) {
          this.removeIdentityLifecycleListeners();
        }
      })
      .catch((err) => {
        if (this.config.debug) {
          console.error("Iris: Failed to initialize visitor ID", err);
        }
      });
  }

  /** Loads evaluated feature flags from the Iris Go server for deterministic rollouts. */
  public async loadFlags(distinctId?: string): Promise<Record<string, boolean>> {
    if (!isBrowser()) return {};
    try {
      const id = distinctId || (await getVisitorIdentity(this.config.siteId, this.config.timezone!).ready);
      const params = new URLSearchParams({
        site_id: this.config.siteId,
        distinct_id: id,
        pathname: window.location.pathname,
      });
      const res = await fetch(`${this.host}/api/flags/evaluate?${params}`);
      if (!res.ok) return this.flags;
      const data = (await res.json()) as { flags?: Record<string, boolean> };
      this.flags = data.flags ?? {};
      return { ...this.flags };
    } catch {
      return { ...this.flags };
    }
  }

  /** Returns the evaluated boolean value for a feature flag loaded via loadFlags(). */
  public isFeatureEnabled(key: string): boolean {
    const val = Boolean(this.flags[key]);
    if (!this.reportedFlags.has(key) && isBrowser()) {
      this.reportedFlags.add(key);
      this.track("$feature_flag_called", { $flag: key, $value: val });
    }
    return val;
  }

  private trackPageview() {
    this.track("$pageview");
  }

  private handlePopState = () => {
    this.trackPageview();
  };

  private handlePageShow = (event: PageTransitionEvent) => {
    if (event.persisted && event.isTrusted) {
      this.trackPageview();
    }
  };

  private handleIdentityVisibilityChange = () => {
    if (document.visibilityState === "hidden") {
      this.flushPendingVisitorEvents();
    }
  };

  private attachIdentityLifecycleListeners() {
    if (!isBrowser() || this.pendingVisitorEvents.size !== 1) return;
    document.addEventListener("visibilitychange", this.handleIdentityVisibilityChange);
    window.addEventListener("pagehide", this.flushPendingVisitorEvents);
  }

  private removeIdentityLifecycleListeners() {
    if (!isBrowser()) return;
    document.removeEventListener("visibilitychange", this.handleIdentityVisibilityChange);
    window.removeEventListener("pagehide", this.flushPendingVisitorEvents);
  }

  private flushPendingVisitorEvents = () => {
    for (const [payload, identity] of this.pendingVisitorEvents) {
      this.transport.send({ ...payload, vid: identity.current });
    }
    this.pendingVisitorEvents.clear();
    this.removeIdentityLifecycleListeners();
    this.transport.flush(true);
  };

  private enableHistoryPatch() {
    if (!isBrowser() || pushStatePatched) return;
    pushStatePatched = true;
    this.originalPushState = history.pushState;
    this.originalReplaceState = history.replaceState;
    const self = this;
    history.pushState = function (...args) {
      const previousUrl = window.location.href;
      self.originalPushState!.apply(history, args);
      if (window.location.href !== previousUrl) {
        self.trackPageview();
      }
    };
    history.replaceState = function (...args) {
      const previousUrl = window.location.href;
      self.originalReplaceState!.apply(history, args);
      if (window.location.href !== previousUrl) {
        self.trackPageview();
      }
    };
    window.addEventListener("popstate", this.handlePopState);
    window.addEventListener("pageshow", this.handlePageShow);
  }

  public stop() {
    if (!this.isStarted || !isBrowser()) return;
    this.isStarted = false;
    this.vitalsRunId++;

    this.flushPendingVisitorEvents();
    this.transport.destroy();

    if (this.autocaptureCleanup) {
      this.autocaptureCleanup();
      this.autocaptureCleanup = null;
    }
    if (this.errorCleanup) {
      this.errorCleanup();
      this.errorCleanup = null;
    }

    if (this.originalPushState) {
      history.pushState = this.originalPushState;
      this.originalPushState = null;
      history.replaceState = this.originalReplaceState!;
      this.originalReplaceState = null;
      pushStatePatched = false;
    }
    window.removeEventListener("popstate", this.handlePopState);
    window.removeEventListener("pageshow", this.handlePageShow);

    pageviewInstances.delete(this);
    if (!pushStatePatched) {
      const nextInstance = pageviewInstances.values().next().value;
      nextInstance?.enableHistoryPatch();
    }
  }
}

export type { AutocaptureConfig, BatchConfig, EventPayload, IrisConfig };
