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
      url: absoluteUrl(event.url, source.url),
      image: absoluteUrl(event.image, source.url)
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
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 2_500)));
  if (source.id === "milton") return extractMilton(page);
  if (source.id === "alpharetta") return extractAlpharetta(page);
  if (source.id === "awesome-alpharetta") return extractAwesomeAlpharetta(page);
  return [];
}

export async function enrichImages(events, limit = 30) {
  const candidates = events.filter(event => event.url && !event.image).slice(0, limit);
  await Promise.all(candidates.map(async event => {
    try {
      const response = await fetch(event.url, {
        headers: { "User-Agent": "WestminsterHOAEvents/1.0 (+https://westminsterhoa.com)" }
      });
      if (!response.ok) return;
      const html = await response.text();
      const image = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta\s+content=["']([^"']+)["']\s+property=["']og:image["']/i)?.[1];
      if (image) event.image = image.replace(/&amp;/g, "&");
    } catch (error) {
      console.error(`Event image enrichment failed for ${event.url}`, error);
    }
  }));
  return events;
}

async function extractMilton(page) {
  const current = await page.evaluate(() => [...document.querySelectorAll('a[href*="/Home/Components/Calendar/Event/"]')].map(link => {
    const cell = link.closest("td");
    const parentText = link.parentElement?.textContent || "";
    const time = parentText.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/i)?.[0] || "";
    const dateLabel = cell?.getAttribute("aria-label")?.replace(/^Scheduled events,\s*/i, "") || "";
    return { title: link.textContent.trim(), start: `${dateLabel} ${time}`.trim(), location: "", url: link.href };
  }));
  const next = await page.$eval('.calendar-module--right a[href*="calendar"], a[href*="curm-"]', link => link.href).catch(() => "");
  if (!next) return current;
  await page.goto(next, { waitUntil: "networkidle2", timeout: 45_000 });
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1_500)));
  const upcoming = await page.evaluate(() => [...document.querySelectorAll('a[href*="/Home/Components/Calendar/Event/"]')].map(link => {
    const cell = link.closest("td");
    const time = link.parentElement?.textContent.match(/\b\d{1,2}:\d{2}\s*[AP]M\b/i)?.[0] || "";
    const dateLabel = cell?.getAttribute("aria-label")?.replace(/^Scheduled events,\s*/i, "") || "";
    return { title: link.textContent.trim(), start: `${dateLabel} ${time}`.trim(), location: "", url: link.href };
  }));
  return [...current, ...upcoming];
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
      const date = link.closest("[data-date]")?.getAttribute("data-date") || "";
      const rawTime = link.querySelector(".fc-event-time")?.textContent.trim() || "";
      const time = rawTime
        .replace(/^(\d+)([ap])$/i, "$1:00 $2m")
        .replace(/^(\d{1,2}:\d{2})([ap])$/i, "$1 $2m");
      results.push({ id, title, start: `${date} ${time}`.trim(), location: "", url: location.href });
    });
    return results;
  });
}

async function extractAwesomeAlpharetta(page) {
  const collect = () => page.evaluate(() => [...document.querySelectorAll("article")].flatMap(article => {
    const titleLink = article.querySelector('a[href*="/event/"]');
    const time = article.querySelector("time")?.textContent.trim() || "";
    const location = article.querySelector('a[href*="/venue/"], a[href*="maps"]')?.textContent.trim() ||
      article.textContent.match(/(?:Venue|Location):?\s*([^\n]+)/i)?.[1]?.trim() || "";
    const image = article.querySelector("img")?.currentSrc || article.querySelector("img")?.src || "";
    if (!titleLink || !time) return [];
    return [{ title: titleLink.textContent.trim(), start: time, location, url: titleLink.href, image }];
  }));
  const events = await collect();
  for (let index = 2; index <= 3; index += 1) {
    const nextUrl = await page.evaluate(pageNumber =>
      [...document.querySelectorAll('a[href]')].find(link =>
        link.textContent.trim().toLowerCase().includes("next events") ||
        link.href.endsWith(`/calendar/list/page/${pageNumber}/`)
      )?.href || "", index).catch(() => "");
    if (!nextUrl) break;
    await page.goto(nextUrl, { waitUntil: "networkidle2", timeout: 45_000 });
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 1_500)));
    events.push(...await collect());
  }
  return events;
}

function clean(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function parseDate(value) {
  if (!value) return null;
  const cleaned = clean(value)
    .replace(/\s*@\s*/g, " ")
    .replace(/\s+-\s+\d{1,2}:\d{2}\s*[AP]M.*$/i, "")
    .replace(/\s+to\s+.*/i, "")
    .replace(/\b(\d{1,2})([ap])\b/i, "$1:00 $2m");
  const monthName = "(January|February|March|April|May|June|July|August|September|October|November|December)";
  const named = cleaned.match(new RegExp(`(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\\s*${monthName}\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\s*(\\d{1,2}:\\d{2}\\s*[AP]M)?`, "i"))
    || cleaned.match(new RegExp(`${monthName}\\s+(\\d{1,2})(?:,\\s*(\\d{4}))?\\s*(\\d{1,2}:\\d{2}\\s*[AP]M)?`, "i"));
  const iso = cleaned.match(/(\d{4})-(\d{2})-(\d{2})\s*(\d{1,2}:\d{2}\s*[AP]M)?/i);
  if (named) {
    const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const month = months.findIndex(item => item.toLowerCase() === named[1].toLowerCase()) + 1;
    const year = Number(named[3]) || new Date().getFullYear();
    return easternDate(year, month, Number(named[2]), named[4] || "12:00 AM");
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
  try { return new URL(value, base).toString(); } catch { return ""; }
}
