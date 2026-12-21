const VID_KEY = "iris_vid";
const VID_DAY_KEY = "iris_vid_day";
const VID_LOCK_NAME = "iris_visitor_id";
const SID_KEY = "iris_sid";
const SID_LAST_ACTIVITY_KEY = "iris_sid_last_activity";
const SESSION_INACTIVITY_MS = 30 * 60 * 1000;

const memoryVisitors = new Map<string, { id: string; day: string }>();
const memorySessions = new Map<string, { id: string; lastActivity: number }>();

export function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

export function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function storageKey(base: string, siteId: string): string {
  return `${base}:${siteId}`;
}

function currentDateKey(timezone: string): string {
  const tz = timezone || "UTC";
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
  }
  const parts = formatter.formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function peekVisitorId(siteId: string, timezone: string): string | null {
  if (!isBrowser()) return null;
  const today = currentDateKey(timezone);
  try {
    const savedDay = localStorage.getItem(storageKey(VID_DAY_KEY, siteId));
    const vid = localStorage.getItem(storageKey(VID_KEY, siteId));
    if (vid && savedDay === today) return vid;
  } catch {
    const mem = memoryVisitors.get(siteId);
    if (mem && mem.day === today) return mem.id;
  }
  return null;
}

function readOrCreateVisitorId(siteId: string, timezone: string): string {
  const today = currentDateKey(timezone);
  const idKey = storageKey(VID_KEY, siteId);
  const dayKey = storageKey(VID_DAY_KEY, siteId);

  if (isBrowser()) {
    try {
      const savedDay = localStorage.getItem(dayKey);
      let vid = localStorage.getItem(idKey);
      if (!vid || savedDay !== today) {
        vid = generateId();
        localStorage.setItem(idKey, vid);
        localStorage.setItem(dayKey, today);
      }
      return vid;
    } catch {
      // fall through to memory map
    }
  }

  const current = memoryVisitors.get(siteId);
  if (!current || current.day !== today) {
    const created = { id: generateId(), day: today };
    memoryVisitors.set(siteId, created);
    return created.id;
  }
  return current.id;
}

export interface VisitorIdentity {
  current: string;
  ready: Promise<string>;
}

export function getVisitorIdentity(siteId: string, timezone: string): VisitorIdentity {
  const existing = peekVisitorId(siteId, timezone);
  if (existing) {
    return { current: existing, ready: Promise.resolve(existing) };
  }

  const fallbackId = generateId();
  const identity: VisitorIdentity = {
    current: fallbackId,
    ready: Promise.resolve(fallbackId),
  };

  const read = () => readOrCreateVisitorId(siteId, timezone);
  const coordinated =
    typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request(storageKey(VID_LOCK_NAME, siteId), read)
      : Promise.resolve(read());

  identity.ready = coordinated
    .then((vid) => {
      identity.current = vid;
      return vid;
    })
    .catch(() => {
      const v = read();
      identity.current = v;
      return v;
    });

  return identity;
}

export function getSessionId(siteId: string): string {
  const now = Date.now();
  const idKey = storageKey(SID_KEY, siteId);
  const activityKey = storageKey(SID_LAST_ACTIVITY_KEY, siteId);
  if (isBrowser()) {
    try {
      let sid = localStorage.getItem(idKey);
      const lastActivity = Number(localStorage.getItem(activityKey) || "0");
      if (!sid || now - lastActivity > SESSION_INACTIVITY_MS) {
        sid = generateId();
        localStorage.setItem(idKey, sid);
      }
      localStorage.setItem(activityKey, String(now));
      return sid;
    } catch {
      // fall through
    }
  }
  const current = memorySessions.get(siteId);
  if (!current || now - current.lastActivity > SESSION_INACTIVITY_MS) {
    const created = { id: generateId(), lastActivity: now };
    memorySessions.set(siteId, created);
    return created.id;
  }
  current.lastActivity = now;
  return current.id;
}
