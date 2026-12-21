import { isBrowser } from "./storage";

export function initAutoCapture(
  trackFn: (name: string, props?: object) => void,
  options: { clicks?: boolean; rageClicks?: boolean } = { clicks: true, rageClicks: false },
): () => void {
  if (!isBrowser()) return () => {};

  let lastEl: Element | null = null;
  let clickTimes: number[] = [];

  const handler = (event: Event) => {
    if (!(event.target instanceof Element)) return;

    // Ancestor-aware opt-out
    if (event.target.closest(".iris-ignore, [data-iris-ignore]")) return;

    // Declarative HTML custom events: data-iris-event="signup_clicked"
    const declarativeEl = event.target.closest("[data-iris-event]");
    if (declarativeEl) {
      const customName = declarativeEl.getAttribute("data-iris-event")?.trim();
      if (customName && !customName.startsWith("$")) {
        const props: Record<string, string> = {};
        for (const attr of Array.from(declarativeEl.attributes)) {
          if (attr.name.startsWith("data-iris-prop-")) {
            props[attr.name.slice("data-iris-prop-".length)] = attr.value;
          }
        }
        trackFn(customName, Object.keys(props).length ? props : undefined);
      }
    }

    const element = event.target.closest('button, a, input[type="submit"], [role="button"]');
    if (!element) return;
    if (element instanceof HTMLInputElement && element.type === "password") return;

    const tagName = element.tagName.toLowerCase();
    const rawClass = typeof element.className === "string"
      ? element.className
      : element.getAttribute("class") || undefined;

    const props: Record<string, any> = {
      $tag: tagName,
      $id: element.id || undefined,
      $class: rawClass,
      $text: (element as HTMLElement).innerText?.trim().slice(0, 50) || "",
    };
    if (tagName === "a") {
      const href = element.getAttribute("href");
      if (href) props.$href = href;
    }

    if (options.clicks) {
      trackFn("$click", props);
    }

    if (options.rageClicks) {
      const now = Date.now();
      if (element === lastEl) {
        clickTimes = clickTimes.filter((t) => now - t < 1000);
        clickTimes.push(now);
        if (clickTimes.length === 3) {
          trackFn("$rage_click", props);
          clickTimes = [];
        }
      } else {
        lastEl = element;
        clickTimes = [now];
      }
    }
  };

  window.addEventListener("click", handler, { capture: true });
  return () => window.removeEventListener("click", handler, { capture: true });
}
