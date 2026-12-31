const LOG_METHODS = new Set(["debug", "info", "warn", "error"]);
const SENSITIVE_KEY = /authorization|body|cookie|email|header|ip|message|password|phone|query|secret|token|url|address/i;
const SECRET_VALUE = /\b(?:Bearer\s+)?(?:eyJ[A-Za-z0-9_-]{10,}|[A-Za-z0-9+/=_-]{32,})\b/g;

export function logEvent(level, event, details = {}) {
  const record = createLogRecord(level, event, details);
  console[record.level](record);
}

export function formatLogRecord(level, event, details = {}, timestamp = new Date().toISOString()) {
  const record = createLogRecord(level, event, details, timestamp);
  return { level: record.level, json: JSON.stringify(record) };
}

function createLogRecord(level, event, details = {}, timestamp = new Date().toISOString()) {
  const method = LOG_METHODS.has(level) ? level : "info";
  return {
    ...sanitizeDetails(details),
    timestamp,
    level: method,
    event: safeString(event, 120)
  };
}

function sanitizeDetails(value, depth = 0) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  if (depth >= 3) return {};
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) => {
      if (SENSITIVE_KEY.test(key)) return [[key, "[REDACTED]"]];
      if (entry instanceof Error) return [[key, errorSummary(entry)]];
      if (entry && typeof entry === "object") {
        return [[key, sanitizeDetails(entry, depth + 1)]];
      }
      if (typeof entry === "string") return [[key, safeString(entry, 160)]];
      if (typeof entry === "number" && Number.isFinite(entry)) return [[key, entry]];
      if (typeof entry === "boolean" || entry === null) return [[key, entry]];
      return [];
    })
  );
}

export function errorSummary(error) {
  if (!error || typeof error !== "object") return { name: "UnknownError" };
  const summary = {
    name: safeString(error.name || "Error", 80)
  };
  const code = error.code ?? error.cause?.code;
  if (typeof code === "string" || Number.isSafeInteger(code)) {
    summary.code = safeString(String(code), 80);
  }
  return summary;
}

function safeString(value, maxLength) {
  return String(value)
    .replace(SECRET_VALUE, "[REDACTED]")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, maxLength);
}
