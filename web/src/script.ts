import { Iris } from "./index";

/**
 * Zero-bundler drop-in script entrypoint served by Iris Go server at /t.js
 * Usage:
 *   <script defer src="https://analytics.yourdomain.com/t.js" data-site="my-site"></script>
 */
(function initIrisScript() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const script = document.currentScript as HTMLScriptElement | null;
  if (!script) return;

  const siteId = script.getAttribute("data-site")?.trim();
  if (!siteId) return;

  let host = script.getAttribute("data-host")?.trim() || "";
  if (!host && script.src) {
    try {
      host = new URL(script.src).origin;
    } catch {
      host = window.location.origin;
    }
  }

  const iris = new Iris({
    host,
    siteId,
    timezone: script.getAttribute("data-timezone")?.trim() || "UTC",
    respectDNT: script.getAttribute("data-dnt") === "true",
    autocapture: {
      pageviews: script.getAttribute("data-pageviews") !== "false",
      clicks: script.getAttribute("data-clicks") === "true",
      errors: script.getAttribute("data-errors") === "true",
      rageClicks: script.getAttribute("data-rage-clicks") === "true",
      webvitals: false, // keep /t.js ultra-tiny; use npm SDK for full web-vitals
    },
    batching: { maxSize: 10, flushInterval: 5000, flushOnLeave: true },
  });

  iris.start();
  (window as unknown as { iris?: Iris }).iris = iris;
})();
