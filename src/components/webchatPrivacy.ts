// An expiry marker is written only for an explicitly opted-in, confirmed request.
// Keeping it separate lets us discard legacy counts without reading them.
const nameKey = "tripsit.webchat.displayName";
const countKey = "tripsit.webchat.requestCount";
const lifetime = 30 * 24 * 60 * 60 * 1000;
export const maxRequestCount = 1000000;

function forget(key: string) {
  try {
    localStorage.removeItem(key + ".expires");
    localStorage.removeItem(key);
  } catch {
    // A storage restriction must never prevent a visitor from getting help.
  }
}

function current(key: string) {
  try {
    const expires = Number(localStorage.getItem(key + ".expires"));
    const now = Date.now();
    if (
      Number.isSafeInteger(expires) &&
      expires > now &&
      expires <= now + lifetime
    )
      return true;
    forget(key);
  } catch {
    return false;
  }
  return false;
}

function save(key: string, value: string) {
  if (!value) return forget(key);
  try {
    localStorage.setItem(key, value);
    localStorage.setItem(key + ".expires", String(Date.now() + lifetime));
  } catch {
    forget(key);
  }
}

export function expireChatDetails() {
  current(nameKey);
  current(countKey);
}

export function readDisplayName() {
  if (typeof window === "undefined" || !current(nameKey)) return "";
  try {
    const value = localStorage.getItem(nameKey);
    if (value && value.trim() && value.length <= 32) return value;
    forget(nameKey);
  } catch {
    return "";
  }
  return "";
}

export function rememberDisplayName(name: string) {
  save(nameKey, name.trim() && name.length <= 32 ? name : "");
}

export function readRequestCount() {
  if (!current(countKey)) return 0;
  try {
    const value = Number(localStorage.getItem(countKey));
    if (Number.isSafeInteger(value) && value > 0 && value <= maxRequestCount)
      return value;
    forget(countKey);
  } catch {
    return 0;
  }
  return 0;
}

export function rememberRequestCount(count: number) {
  save(
    countKey,
    count > 0 && count <= maxRequestCount && Number.isSafeInteger(count)
      ? String(count)
      : "",
  );
}
