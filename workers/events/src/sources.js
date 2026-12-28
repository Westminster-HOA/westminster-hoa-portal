export const SOURCES = [
  { id: "milton", name: "City of Milton", url: "https://www.miltonga.gov/residents/calendar" },
  { id: "alpharetta", name: "City of Alpharetta", url: "https://www.alpharetta.ga.us/city-events" },
  { id: "awesome-alpharetta", name: "Awesome Alpharetta", url: "https://www.awesomealpharetta.com/calendar/" }
];

export function normalizeEvents(events, source, now = Date.now()) {
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  const unique = new Map();
  for (const event of events) {
    const start = parseDate(event.start);
    const title = clean(event.title);
    if (!start || start < cutoff || !title || /^canceled\b/i.test(title)) continue;
    const normalized = {
      id: `${source.id}:${event.id || event.url || `${title}:${start.toISOString()}`}`,
      title,
      start: start.toISOString(),
      end: parseDate(event.end)?.toISOString() || null,
      location: clean(event.location) || `${source.name} area`,
      source: source.name,
      url: absoluteUrl(event.url, source.url)
    };
    const key = `${title.toLowerCase()}|${normalized.start}|${normalized.location.toLowerCase()}`;
    if (!unique.has(key)) unique.set(key, normalized);
  }
  return [...unique.values()];
}

export function sortEvents(events) {
  return events.sort((a, b) =>
    new Date(a.start).getTime() - new Date(b.start).getTime() ||
    a.title.localeCompare(b.title)
  );
}

export async function extractSource(page, source) {
  await page.goto(source.url, { waitUntil: "networkidle2", timeout: 45_000 });
  await page.waitForTimeout(2_500);
  if (source.id === "milton") return extractMilton(page);
  if (source.id === "alpharetta") return extractAlpharetta(page);
  if (source.id === "awesome-alpharetta") return extractAwesomeAlpharetta(page);
  return [];
}

async function extractMilton(page) {
  return page.evaluate(() => [...document.querySelectorAll('a[href*="/Home/Components/Calendar/Event/"]')].map(link => {
    const cell = link.closest("td");
    const parentText = link.parentElement?.textContent || "";
    const time = parentText.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/i)?.[0] || "";
    const dateLabel = cell?.getAttribute("aria-label")?.replace(/^Scheduled events,\s*/i, "") || "";
    return { title: link.textContent.trim(), start: `${dateLabel} ${time}`.trim(), location: "", url: link.href };
  }));
}

async function extractAlpharetta(page) {
  return page.evaluate(() => {
    const results = [];
    const seen = new Set();
    document.querySelectorAll(".fc-event").forEach(link => {
      const label = link.getAttribute("aria-label") || "";
      const title = link.querySelector(".fc-event-title")?.textContent.trim() || "";
      const id = link.getAttribute("data-id") || `${title}:${label}`;
      if (seen.has(id)) return;
      seen.add(id);
      const dateMatch = label.match(/((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),[^,]+,\s*\d{4})(?:\s+(\d{1,2}:\d{2}\s*[AP]M))?/i);
      results.push({ id, title, start: dateMatch ? `${dateMatch[1]} ${dateMatch[2] || ""}`.trim() : label, location: "", url: location.href });
    });
    return results;
  });
}

async function extractAwesomeAlpharetta(page) {
  return page.evaluate(() => [...document.querySelectorAll("article")].flatMap(article => {
    const titleLink = article.querySelector('a[href*="/event/"]');
    const time = article.querySelector("time")?.textContent.trim() || "";
    const location = article.querySelector('a[href*="/venue/"], a[href*="maps"]')?.textContent.trim() ||
      article.textContent.match(/(?:Venue|Location):?\s*([^\n]+)/i)?.[1]?.trim() || "";
    if (!titleLink || !time) return [];
    return [{ title: titleLink.textContent.trim(), start: time, location, url: titleLink.href }];
  }));
}

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function parseDate(value) {
  if (!value) return null;
  let cleaned = clean(value)
    .replace(/\s*@\s*/g, " ")
    .replace(/\s+-\s+\d{1,2}:\d{2}\s*[AP]M.*$/i, "")
    .replace(/\s+to\s+.*/i, "")
    .replace(/\b(\d{1,2})([ap])\b/i, "$1:00 $2m");
  if (!/\b20\d{2}\b/.test(cleaned)) {
    const currentYear = new Date().getFullYear();
    cleaned = `${cleaned}, ${currentYear}`;
  }
  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

function absoluteUrl(value, base) {
  if (!value) return "";
  try { return new URL(value, base).toString(); } catch { return ""; }
}
