import { DurableObject } from "cloudflare:workers";

export class RateLimiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS counters (
          key TEXT PRIMARY KEY,
          window TEXT NOT NULL,
          count INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
      ctx.storage.sql.exec(
        "CREATE INDEX IF NOT EXISTS counters_expires_at_idx ON counters (expires_at)"
      );
    });
  }

  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/reserve") {
      return new Response("Not Found", { status: 404 });
    }
    const { entries, now } = await request.json();
    return Response.json(this.reserve(entries, now));
  }

  reserve(entries, now = Date.now()) {
    if (!Array.isArray(entries) || entries.length < 1 || entries.length > 8) {
      throw new TypeError("Rate limit entries are invalid.");
    }
    if (!Number.isSafeInteger(now)) {
      throw new TypeError("Rate limit timestamp is invalid.");
    }
    const reservations = entries.map(entry => {
      const key = String(entry?.key || "");
      const window = String(entry?.window || "");
      const limit = Number(entry?.limit);
      const expiresAt = Number(entry?.expiresAt);
      if (!key || !window || !Number.isSafeInteger(limit) || limit < 1 ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
        throw new TypeError("Rate limit reservation is invalid.");
      }
      return { key, window, limit, expiresAt };
    });
    if (new Set(reservations.map(entry => entry.key)).size !== reservations.length) {
      throw new TypeError("Rate limit reservation keys must be unique.");
    }

    return this.ctx.storage.transactionSync(() => {
      const tx = this.ctx.storage.sql;
      tx.exec("DELETE FROM counters WHERE expires_at <= ?", now);
      const current = reservations.map(entry => {
        const row = tx.exec(
          "SELECT window, count FROM counters WHERE key = ?",
          entry.key
        ).toArray()[0];
        const count = row?.window === entry.window ? Number(row.count) : 0;
        return count;
      });
      const deniedIndex = current.findIndex(
        (count, index) => count >= reservations[index].limit
      );
      if (deniedIndex >= 0) {
        return {
          allowed: false,
          counts: current,
          deniedIndex
        };
      }

      const counts = reservations.map((entry, index) => {
        const count = current[index] + 1;
        tx.exec(`
          INSERT INTO counters (key, window, count, expires_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            window = excluded.window,
            count = excluded.count,
            expires_at = excluded.expires_at
        `, entry.key, entry.window, count, entry.expiresAt);
        return count;
      });
      return { allowed: true, counts, deniedIndex: -1 };
    });
  }
}
