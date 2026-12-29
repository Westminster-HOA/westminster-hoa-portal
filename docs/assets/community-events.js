(function () {
  const API_URL = globalThis.location?.hostname?.includes("-staging")
    ? "https://westminster-hoa-events-staging.westminster-hoa.workers.dev/api/events?channel=portal"
    : "https://events.westminsterhoa.com/api/events?channel=portal";
  let loadPromise;

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function icsEscape(value) {
    return String(value || "")
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");
  }

  function icsTimestamp(value) {
    return new Date(value).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  }

  function downloadCalendarEvent(event) {
    const start = new Date(event.start);
    const end = event.end ? new Date(event.end) : new Date(start.getTime() + 60 * 60 * 1000);
    const calendar = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Westminster HOA//Community Events//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${icsEscape(`${event.id || event.url}-${start.getTime()}@westminsterhoa.com`)}`,
      `DTSTAMP:${icsTimestamp(new Date())}`,
      `DTSTART:${icsTimestamp(start)}`,
      `DTEND:${icsTimestamp(end)}`,
      `SUMMARY:${icsEscape(event.title)}`,
      `LOCATION:${icsEscape(event.location)}`,
      `DESCRIPTION:${icsEscape(`${event.source}${event.url ? `\\n${event.url}` : ""}`)}`,
      event.url ? `URL:${event.url}` : "",
      "END:VEVENT",
      "END:VCALENDAR"
    ].filter(Boolean).join("\r\n");
    const blob = new Blob([calendar], { type: "text/calendar;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${event.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event"}.ics`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
  }

  function sourceTone(source) {
    if (source.includes("Awesome")) return "appen";
    if (source.includes("Milton")) return "milton";
    if (source.includes("Alpharetta")) return "alpharetta";
    return "appen";
  }

  function renderEmpty(root, message) {
    root.innerHTML = `
      <div class="events-empty">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3v3M19 3v3M4 5h16v15H4zM4 9h16M8 13h2M14 13h2M8 17h2"/></svg>
        <strong>No upcoming events yet</strong>
        <span>${escapeHtml(message)}</span>
      </div>`;
  }

  function renderEvents(root, events) {
    const grouped = new Map();
    events.forEach(event => {
      const start = new Date(event.start);
      if (Number.isNaN(start.getTime())) return;
      const key = start.toLocaleDateString("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(event);
    });

    if (!grouped.size) {
      renderEmpty(root, "The collector is checking the city calendars and local publications.");
      return;
    }

    root.innerHTML = `<div class="events-waterfall">${[...grouped.entries()].map(([key, items]) => {
      const date = new Date(items[0].start);
      const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", day: "2-digit" }).format(date);
      const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(date);
      const month = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short" }).format(date);
      return `
        <section class="events-date-group" aria-labelledby="event-date-${key.replaceAll("/", "-")}">
          <div class="events-date" aria-hidden="true">
            <span class="events-date__month">${escapeHtml(month)}</span>
            <strong>${escapeHtml(day)}</strong>
            <span class="events-date__day">${escapeHtml(weekday)}</span>
          </div>
          <div class="events-date__rail" aria-hidden="true"><span></span></div>
          <div class="events-date__items">
            ${items.map((event, index) => {
              const start = new Date(event.start);
              const time = new Intl.DateTimeFormat("en-US", {
                timeZone: "America/New_York",
                hour: "numeric",
                minute: "2-digit"
              }).format(start);
              const url = safeUrl(event.url);
              const title = url
                ? `<a href="${url}" target="_blank" rel="noopener">${escapeHtml(event.title)}</a>`
                : escapeHtml(event.title);
              const locationUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location || `${event.title} ${event.source}`)}`;
              const imageUrl = safeUrl(event.image);
              const listings = (event.sources || [{ name: event.source, url: event.url }]).filter(item => item.name && safeUrl(item.url));
              return `
                <article class="event-card event-card--${index % 2 ? "right" : "left"}">
                  ${imageUrl
                    ? `<img class="event-card__thumbnail" src="${imageUrl}" alt="" loading="lazy">`
                    : `<span class="event-card__mark event-card__mark--${sourceTone(event.source || "")}" aria-hidden="true">${escapeHtml(sourceTone(event.source || "").charAt(0).toUpperCase())}</span>`}
                  <div class="event-card__meta">
                    <time datetime="${escapeHtml(event.start)}">${escapeHtml(time)}</time>
                  </div>
                  <h3>${title}</h3>
                  <p class="event-location">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.1 7-13a7 7 0 1 0-14 0c0 6.9 7 13 7 13Zm0-10a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z"/></svg>
                    <a href="${locationUrl}" target="_blank" rel="noopener">${escapeHtml(event.location)}</a>
                  </p>
                  <button class="event-calendar-button" type="button" data-event-id="${escapeHtml(event.id)}">Add to calendar</button>
                  ${listings.length ? `<div class="event-listings">${listings.map(item =>
                    `<a class="event-source event-source--${sourceTone(item.name)}" href="${safeUrl(item.url)}" target="_blank" rel="noopener">${escapeHtml(item.name)}</a>`
                  ).join(" ")}</div>` : ""}
                </article>`;
            }).join("")}
          </div>
        </section>`;
    }).join("")}</div>`;
    root.querySelectorAll("[data-event-id]").forEach(button => {
      button.addEventListener("click", () => {
        const event = events.find(item => item.id === button.dataset.eventId);
        if (event) downloadCalendarEvent(event);
      });
    });
  }

  async function loadEvents() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const root = document.querySelector("[data-events-widget]");
      const meta = document.getElementById("community-events-meta");
      if (!root) return;
      const response = await fetch(API_URL, { headers: { Accept: "application/json" } });
      if (!response.ok && response.status !== 202) throw new Error(`Event request failed (${response.status}).`);
      const payload = await response.json();
      renderEvents(root, payload.events || []);
      if (meta) {
        const refreshed = payload.refreshedAt
          ? new Date(payload.refreshedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })
          : "the next scheduled refresh";
        meta.textContent = payload.refreshedAt
          ? `Updated ${refreshed}`
          : `Sources update daily; next check scheduled after ${refreshed}.`;
      }
      if (payload.events?.length) root.querySelector(".events-waterfall")?.setAttribute("aria-label", `${payload.events.length} upcoming local events`);
      if (response.status === 202) {
        setTimeout(() => {
          loadPromise = null;
          loadEvents();
        }, 10_000);
      }
    })().catch(error => {
      const root = document.querySelector("[data-events-widget]");
      if (root) renderEmpty(root, "Events are temporarily unavailable. Please check again shortly.");
      console.error(error);
    });
    return loadPromise;
  }

  document.addEventListener("DOMContentLoaded", loadEvents);
  document.addEventListener("document$", loadEvents);
})();
