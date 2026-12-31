import { DurableObject } from "cloudflare:workers";

export class OAuthStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS authorization_codes (
          code TEXT PRIMARY KEY,
          client_id TEXT NOT NULL,
          redirect_uri TEXT NOT NULL,
          challenge TEXT NOT NULL,
          resource TEXT NOT NULL,
          scope TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `);
    });
  }

  async fetch(request) {
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    const body = await request.json();
    const pathname = new URL(request.url).pathname;
    if (pathname === "/store-code") {
      this.storeCode(body.code, body.record, body.expiresAt);
      return new Response(null, { status: 204 });
    }
    if (pathname === "/consume-code") {
      return Response.json(this.consumeCode(body.code));
    }
    return new Response("Not Found", { status: 404 });
  }

  storeCode(code, record, expiresAt) {
    if (!/^[A-Fa-f0-9]{64}$/.test(code) ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
      throw new TypeError("OAuth authorization code is invalid.");
    }
    return this.ctx.storage.transactionSync(() => {
      const tx = this.ctx.storage.sql;
      tx.exec("DELETE FROM authorization_codes WHERE expires_at <= ?", Date.now());
      tx.exec(`
        INSERT INTO authorization_codes
          (code, client_id, redirect_uri, challenge, resource, scope, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, code, record.clientId, record.redirectUri, record.challenge,
      record.resource, record.scope, expiresAt);
      return true;
    });
  }

  consumeCode(code) {
    if (!/^[A-Fa-f0-9]{64}$/.test(code)) {
      throw new TypeError("OAuth authorization code is invalid.");
    }
    return this.ctx.storage.transactionSync(() => {
      const tx = this.ctx.storage.sql;
      tx.exec("DELETE FROM authorization_codes WHERE expires_at <= ?", Date.now());
      const record = tx.exec(`
        DELETE FROM authorization_codes
        WHERE code = ? AND expires_at > ?
        RETURNING client_id, redirect_uri, challenge, resource, scope
      `, code, Date.now()).toArray()[0];
      if (!record) return null;
      return {
        clientId: record.client_id,
        redirectUri: record.redirect_uri,
        challenge: record.challenge,
        resource: record.resource,
        scope: record.scope
      };
    });
  }
}
