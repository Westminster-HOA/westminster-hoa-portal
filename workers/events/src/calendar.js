const DEFAULT_DURATION_MS = 60 * 60 * 1000;
const encoder = new TextEncoder();

export function createCalendar(events, generatedAt = new Date()) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Westminster HOA//Community Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Westminster HOA Events",
    "X-WR-CALDESC:Upcoming community events from Westminster HOA and nearby public calendars.",
    ...events.flatMap(event => eventLines(event, generatedAt)),
    "END:VCALENDAR"
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

function eventLines(event, generatedAt) {
  const start = new Date(event.start);
  if (Number.isNaN(start.getTime())) return [];
  const parsedEnd = event.end ? new Date(event.end) : null;
  const end = parsedEnd && !Number.isNaN(parsedEnd.getTime()) && parsedEnd > start
    ? parsedEnd
    : new Date(start.getTime() + DEFAULT_DURATION_MS);
  const sourceText = String(event.source || "Community event");
  const description = event.url ? `${sourceText}\\n${event.url}` : sourceText;
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(eventUid(event))}`,
    `DTSTAMP:${formatTimestamp(generatedAt)}`,
    `DTSTART:${formatTimestamp(start)}`,
    `DTEND:${formatTimestamp(end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    `LOCATION:${escapeText(event.location)}`,
    `DESCRIPTION:${escapeText(description)}`,
    event.url ? `URL:${event.url}` : "",
    "END:VEVENT"
  ].filter(Boolean);
}

export function eventUid(event) {
  const identity = event.id || event.url || `${event.title}|${event.start}|${event.location}`;
  return `${String(identity).replace(/\s+/g, "-").replace(/[^A-Za-z0-9._:@/-]/g, "")}@westminsterhoa.com`;
}

export function escapeText(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function formatTimestamp(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("Invalid calendar timestamp");
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function foldLine(line) {
  const folded = [];
  let current = "";
  let currentBytes = 0;
  for (const character of line) {
    const characterBytes = encoder.encode(character).length;
    const limit = folded.length ? 74 : 75;
    if (currentBytes + characterBytes > limit) {
      folded.push(current);
      current = " ";
      currentBytes = 1;
    }
    current += character;
    currentBytes += characterBytes;
  }
  folded.push(current);
  return folded.join("\r\n");
}
