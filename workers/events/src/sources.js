export const SOURCES = [
  { id: "milton", name: "City of Milton", url: "https://www.miltonga.gov/residents/calendar" },
  { id: "alpharetta", name: "City of Alpharetta", url: "https://www.alpharetta.ga.us/city-events" },
  { id: "awesome-alpharetta", name: "Awesome Alpharetta", url: "https://www.awesomealpharetta.com/calendar/" }
];

export function normalizeEvents(events, source, now = Date.now()) {
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  const horizon = new Date(cutoff);
  horizon.setDate(horizon.getDate() + 30);
  const unique = new Map();
  for (const event of events) {
    const start = parseDate(event.start, cutoff);
    const end = parseDate(event.end, start || cutoff);
    const title = clean(event.title);
    if (!start || start < cutoff || start >= horizon || !title ||
        /^(?:canceled|city hall closed for holiday)\b/i.test(title)) continue;
    const normalized = {
      id: `${source.id}:${event.id || event.url || `${title}:${start.toISOString()}`}`,
      title,
      start: start.toISOString(),
      end: end && end.getTime() - start.getTime() > 60_000 ? end.toISOString() : null,
      location: clean(event.location) || `${source.name} area`,
      source: source.name,
      url: absoluteUrl(event.url, source.url),
      image: absoluteUrl(event.image, source.url)
    };
    const key = `${title.toLowerCase()}|${normalized.start}|${normalized.location.toLowerCase()}`;
    if (!unique.has(key)) unique.set(key, normalized);
  }

  return [...unique.values()];
}

export function summarizeUnnormalized(events) {
  return events.slice(0, 5).map(event => ({ title: event.title, start: event.start }));
}

export function sortEvents(events) {
  return events.sort((a, b) =>
    new Date(a.start).getTime() - new Date(b.start).getTime() ||
    a.title.localeCompare(b.title)
  );
}

export async function extractSource(page, source) {
  if (source.id === "alpharetta") return extractAlpharettaFeed(source);
  await page.goto(source.url, { waitUntil: "networkidle2", timeout: 45_000 });
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 2_500)));
  if (source.id === "milton") return extractMilton(page);
  if (source.id === "awesome-alpharetta") return extractAwesomeAlpharetta(page);
  return [];
}

async function extractMilton(page) {
  const collect = () => page.evaluate(() => [...document.querySelectorAll("a[href]")].flatMap(link => {
    const href = link.getAttribute("href") || "";
    if (!/\/(?:home\/components\/)?calendar\/event\//i.test(href) &&
        !/calendar\.aspx\?[^#]*(?:eid|eventid)=/i.test(href)) return [];
    const title = link.textContent.replace(/\s+/g, " ").trim();
    if (!title) return [];
    const container = link.closest("td, [data-date], li, article") || link.parentElement;
    const dateElement = link.closest("[data-date]") || [container, ...(container?.querySelectorAll("[data-date], [aria-label]") || [])]
      .find(element => /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/i.test(element.getAttribute("data-date") || element.getAttribute("aria-label") || ""));
    const dateLabel = (dateElement?.getAttribute("data-date") || dateElement?.getAttribute("aria-label") || "")
      .replace(/^Scheduled events,\s*/i, "");
    const wrapperText = link.parentElement?.textContent || "";
    const time = wrapperText.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/i)?.[0] || "";
    return [{ title, start: `${dateLabel} ${time}`.trim(), location: "City of Milton area", url: link.href }];
  }));
  await page.waitForTimeout(2_000);
  const current = await collect();
  const next = await page.evaluate(() => {
    const candidates = [...document.querySelectorAll("a[href]")];
    return candidates.find(link =>
      /(?:next month|next events|go to the next)/i.test(`${link.getAttribute("aria-label") || ""} ${link.textContent}`) ||
      /\/-curm-\d+\/-cury-\d+/.test(link.href)
    )?.href || "";
  });
  if (!next) return current;
  await page.goto(next, { waitUntil: "networkidle2", timeout: 45_000 });
  await page.waitForTimeout(2_000);
  return [...current, ...await collect()];
}

async function extractAlpharettaFeed(source) {
  const pageResponse = await fetch(source.url);
  if (!pageResponse.ok) throw new Error(`Alpharetta page request failed (${pageResponse.status})`);
  const html = await pageResponse.text();
  const token = html.match(/"userToken":"(Bearer [^"]+)"/)?.[1];
  if (!token) throw new Error("Alpharetta calendar token was not found");
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 31);
  const query = new URLSearchParams({
    "$top": "100",
    "$skip": "0",
    "$orderby": "data/eventdate/iv/startDate asc",
    "$filter": `data/eventdate/iv/endDate ge ${start.toISOString()} and data/eventdate/iv/startDate le ${end.toISOString()}`
  });
  const response = await fetch(`https://content.civicplus.com/api/content/ga-alpharetta/event?${query}`, {
    headers: { Authorization: token }
  });
  if (!response.ok) throw new Error(`Alpharetta event feed failed (${response.status})`);
  const payload = await response.json();
  return (payload.items || []).map(item => {
    const data = item.data || {};
    const title = data.title?.en || item.titles?.title?.en || "";
    const eventDate = data.eventdate?.iv || {};
    const link = data.EventLink?.iv || {};
    const imageId = data.image?.iv?.[0];
    return {
      id: item.id || item.slug,
      title,
      start: eventDate.startDate,
      end: eventDate.endDate,
      location: data.location?.iv || data.EventLocation?.iv || "",
      url: link.url || source.url,
      image: imageId ? `https://content.civicplus.com/api/assets/ga-alpharetta/${imageId}?width=320&height=220&mode=crop` : ""
    };
  });
}

async function extractAwesomeAlpharetta(page) {
  return page.evaluate(async () => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 30);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    const events = [];
    let pageNumber = 1;
    while (pageNumber <= 8) {
      const response = await fetch(
        `/wp-json/tribe/events/v1/events?start_date=${startDate}&end_date=${endDate}&per_page=50&page=${pageNumber}`,
        { headers: { Accept: "application/json" } }
      );
      if (!response.ok) throw new Error(`Awesome Alpharetta API failed (${response.status})`);
      const payload = await response.json();
      events.push(...(payload.events || []).map(event => ({
        id: event.id,
        title: event.title,
        start: `${event.utc_start_date.replace(" ", "T")}Z`,
        end: event.utc_end_date ? `${event.utc_end_date.replace(" ", "T")}Z` : "",
        location: event.venue?.venue || "",
        url: event.url,
        image: event.image?.url || event.image?.sizes?.medium?.url || ""
      })));
      if (pageNumber >= Number(payload.total_pages || 1)) break;
      pageNumber += 1;
    }
    return events;
  });
}

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function parseDate(value, reference = new Date()) {
  if (!value) return null;
  const cleaned = clean(value)
    .replace(/\s*@\s*/g, " ")
    .replace(/\s+-\s+\d{1,2}:\d{2}\s*[AP]M.*$/i, "")
    .replace(/\s+to\s+.*/i, "")
    .replace(/\b(\d{1,2})([ap])\b/i, "$1:00 $2m");
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(cleaned)) {
    const timestamp = new Date(cleaned);
    return Number.isFinite(timestamp.getTime()) ? timestamp : null;
  }
  const monthName = "(January|February|March|April|May|June|July|August|September|October|November|December)";
  const yearless = cleaned.match(new RegExp(`^${monthName}\\s+(\\d{1,2}),?\\s+(\\d{1,2}:\\d{2}\\s*[AP]M)$`, "i"));
  const named = cleaned.match(new RegExp(`(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\\s*${monthName}\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\s*(\\d{1,2}:\\d{2}\\s*[AP]M)?`, "i"))
    || cleaned.match(new RegExp(`${monthName}\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\s*(\\d{1,2}:\\d{2}\\s*[AP]M)?`, "i"));
  const iso = cleaned.match(/(\d{4})-(\d{2})-(\d{2})\s*(\d{1,2}:\d{2}\s*[AP]M)?/i);
  if (yearless) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const month = months.findIndex(item => item.toLowerCase() === yearless[1].toLowerCase()) + 1;
    let year = reference.getFullYear();
    let candidate = easternDate(year, month, Number(yearless[2]), yearless[3]);
    if (candidate && candidate < reference) candidate = easternDate(year += 1, month, Number(yearless[2]), yearless[3]);
    return candidate;
  }
  if (named) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const month = months.findIndex(item => item.toLowerCase() === named[1].toLowerCase()) + 1;
    const explicitYear = Number(named[3]);
    let year = explicitYear || reference.getFullYear();
    let candidate = easternDate(year, month, Number(named[2]), named[4] || "12:00 AM");
    if (!explicitYear && candidate && candidate < reference) {
      candidate = easternDate(year += 1, month, Number(named[2]), named[4] || "12:00 AM");
    }
    return candidate;
  }
  if (iso) return easternDate(Number(iso[1]), Number(iso[2]), Number(iso[3]), iso[4] || "12:00 AM");
  const parsed = Date.parse(cleaned);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

function easternDate(year, month, day, time) {
  const match = String(time).match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === "PM") hour += 12;
  const offset = isEasternDaylightTime(year, month, day) ? "-04:00" : "-05:00";
  return new Date(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${match[2]}:00${offset}`);
}

function isEasternDaylightTime(year, month, day) {
  const march = new Date(Date.UTC(year, 2, 8));
  const marchSecondSunday = 8 + ((7 - march.getUTCDay()) % 7);
  const november = new Date(Date.UTC(year, 10, 1));
  const novemberFirstSunday = 1 + ((7 - november.getUTCDay()) % 7);
  const point = Date.UTC(year, month - 1, day);
  return point >= Date.UTC(year, 2, marchSecondSunday) && point < Date.UTC(year, 10, novemberFirstSunday);
}

function absoluteUrl(value, base) {
  if (!value) return "";
  try {
    const url = new URL(value, base);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}
