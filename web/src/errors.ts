import { isBrowser } from "./storage";

export function initErrorCapture(
  trackFn: (name: string, props?: object) => void,
): () => void {
  if (!isBrowser()) return () => {};

  const seenRecent = new Map<string, number>();

  const emit = (type: string, message: string, stack?: string) => {
    const cleanMsg = (message || "Unknown error").slice(0, 200);
    const fingerprint = `${type}:${cleanMsg.slice(0, 80)}`;
    const now = Date.now();
    // Deduplicate identical error bursts within 5 seconds
    const prev = seenRecent.get(fingerprint);
    if (prev && now - prev < 5000) return;
    seenRecent.set(fingerprint, now);

    trackFn("$exception", {
      $type: type,
      $message: cleanMsg,
      $fingerprint: fingerprint,
      $stack: stack ? stack.slice(0, 800) : undefined,
    });
  };

  const onError = (event: ErrorEvent) => {
    const err = event.error;
    emit(err?.name || "Error", err?.message || event.message, err?.stack);
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    if (reason instanceof Error) {
      emit(reason.name || "UnhandledRejection", reason.message, reason.stack);
    } else {
      emit("UnhandledRejection", String(reason ?? "Promise rejected"));
    }
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
