import { logEvent } from "../../../src/structured-log.js";

export async function handleDirectoryRequest(request, env) {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  }

  try {
    const origin = request.headers.get("Origin");
    const allowedOrigins = new Set(
      [
        env.PUBLIC_ORIGIN,
        ...(String(env.PUBLIC_ORIGINS || "").split(",")),
        "https://westminster-hoa-portal.westminster-hoa.workers.dev"
      ]
        .map(value => String(value || "").trim())
        .filter(Boolean)
        .map(value => new URL(value).origin)
    );
    if (origin && !allowedOrigins.has(origin)) {
      return Response.json({ error: "Origin not allowed." }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    if (body.lock === true) {
      return new Response(null, {
        status: 204,
        headers: {
          "Set-Cookie": "hoa_directory=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"
        }
      });
    }
    const submittedPassword = String(body.password || "").trim();
    const session = await validSession(request, env.DIRECTORY_PASSWORD);
    const verifiedEmail = normalizeEmail(request.headers.get("X-Directory-Email"));
    const authRequired = env.AUTH0_DIRECTORY_ENFORCED === "true";
    if (body.resume === true && !session && !verifiedEmail) {
      return Response.json({ error: "Directory session not found." }, { status: 401 });
    }
    if (!session && !await allowDirectoryAttempt(request, env)) {
      return Response.json(
        { error: "Too many access attempts. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": "300" } }
      );
    }
    if (!session && (authRequired && !verifiedEmail)) {
      return Response.json({ error: "Verify your resident email to continue." }, { status: 401 });
    }
    if (!session && !verifiedEmail &&
      (!env.DIRECTORY_PASSWORD || !timingSafeEqual(submittedPassword, env.DIRECTORY_PASSWORD))) {
      return Response.json({ error: "Invalid resident directory password." }, { status: 401 });
    }
    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    if (!session) {
      responseHeaders.append("Set-Cookie", await createSessionCookie(env.DIRECTORY_PASSWORD));
    }
    if (env.DIRECTORY_MOCK_DATA === "true") {
      return Response.json({
        residents: [{
          name: "Staging Fixture Household",
          address: "1000 Example Lane",
          lot: "TEST",
          email: "",
          email2: "",
          phone: "",
          phone2: ""
        }],
        count: 1
      }, { headers: { ...Object.fromEntries(responseHeaders), "X-Staging-Fixture": "true" } });
    }

    const tokenParams = new URLSearchParams({
      refresh_token: env.ZOHO_REFRESH_TOKEN,
      client_id: env.ZOHO_CLIENT_ID,
      client_secret: env.ZOHO_CLIENT_SECRET,
      grant_type: "refresh_token"
    });
    const tokenRes = await fetch("https://accounts.zoho.com/oauth/v2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString()
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return Response.json({ error: "Unable to authenticate with directory service." }, { status: 502 });
    }

    const sheetForm = new URLSearchParams({
      method: "worksheet.records.fetch",
      worksheet_name: env.ZOHO_SHEET_WORKSHEET_NAME || "Member Directory (Update May26)",
      header_row: "1",
      records_start_index: "1",
      count: "500"
    });
    const sheetRes = await fetch(`https://sheet.zoho.com/api/v2/${env.ZOHO_SHEET_WORKBOOK_ID}`, {
      method: "POST",
      headers: {
        "Authorization": `Zoho-oauthtoken ${tokenData.access_token}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: sheetForm.toString()
    });
    const sheetData = await sheetRes.json();
    if (!sheetRes.ok || sheetData.status === "failure") {
      return Response.json({ error: "Failed to load directory records." }, { status: 502 });
    }

    const getField = (record, names) => {
      for (const name of names) {
        if (record[name] != null && String(record[name]).trim()) return String(record[name]).trim();
      }
      return "";
    };
    const joinFields = (record, names) => names
      .map(name => getField(record, [name]))
      .filter(Boolean)
      .join(" ");
    const residents = (sheetData.records || [])
      .map(record => ({
        name: [
          joinFields(record, ["First Name", "Last Name"]),
          joinFields(record, ["First Name 2", "Last Name 2"])
        ].filter(Boolean).join(" & "),
        address: joinFields(record, ["Street Number", "Street Name"]),
        lot: getField(record, ["LOT", "Lot / Unit", "Lot", "Lot Number", "Unit"]),
        email: getField(record, ["Homeowner Email", "Email", "Email Address"]),
        email2: getField(record, ["Homeowner Email 2", "Email 2"]),
        phone: getField(record, ["Homeowner Phone", "Phone", "Phone Number", "Mobile"]),
        phone2: getField(record, ["Homeowner 2 Phone", "Phone 2"])
      }))
      .filter(resident => resident.name || resident.address);
    if (!session && verifiedEmail && env.DIRECTORY_MOCK_DATA !== "true" && !residents.some(resident =>
      [resident.email, resident.email2].some(email => normalizeEmail(email) === verifiedEmail)
    )) {
      return Response.json(
        { error: "This email is not authorized for the resident directory." },
        { status: 403 }
      );
    }

    const directoryResponse = Response.json(
      { residents, count: residents.length },
      { headers: responseHeaders }
    );
    directoryResponse.headers.set("X-Content-Type-Options", "nosniff");
    directoryResponse.headers.set("Referrer-Policy", "no-referrer");
    directoryResponse.headers.set("Cache-Control", "no-store, private");
    directoryResponse.headers.set("CDN-Cache-Control", "no-store");
    directoryResponse.headers.set("X-Frame-Options", "DENY");
    directoryResponse.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    return directoryResponse;
  } catch (error) {
    logEvent("error", "directory.request_failed", { service: "directory", error });
    return Response.json({ error: "Server error loading directory." }, { status: 500 });
  }
}

function timingSafeEqual(left, right) {
  const a = new TextEncoder().encode(String(left || ""));
  const b = new TextEncoder().encode(String(right || ""));
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let index = 0; index < a.length; index++) mismatch |= a[index] ^ b[index];
  return mismatch === 0;
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

async function sign(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(signature)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function validSession(request, secret) {
  if (!secret) return false;
  const cookie = request.headers.get("Cookie")?.match(/(?:^|;\s*)hoa_directory=([^;]+)/)?.[1];
  if (!cookie) return false;
  const [expires, signature] = cookie.split(".");
  if (!expires || !signature || Number(expires) <= Date.now()) return false;
  return timingSafeEqual(signature, await sign(secret, expires));
}

async function createSessionCookie(secret) {
  const expires = String(Date.now() + 15 * 60 * 1000);
  const signature = await sign(secret, expires);
  return `hoa_directory=${expires}.${signature}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900`;
}

async function allowDirectoryAttempt(request, env) {
  if (env.DIRECTORY_MOCK_DATA === "true") return true;
  if (!env.RATE_LIMITER) {
    throw new Error("Directory rate limiter unavailable.");
  }
  const client = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(client.split(",")[0].trim()));
  const clientHash = [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, "0")).join("").slice(0, 20);
  const now = new Date();
  const response = await env.RATE_LIMITER.getByName("directory").fetch(
    "https://rate-limiter.internal/reserve",
    {
      method: "POST",
      body: JSON.stringify({
        now: now.getTime(),
        entries: [{
          key: `directory:${clientHash}`,
          window: now.toISOString().slice(0, 16),
          limit: 10,
          expiresAt: now.getTime() + 600_000
        }]
      })
    }
  );
  if (!response.ok) throw new Error(`Directory rate limiter failed: ${response.status}`);
  const reservation = await response.json();
  return reservation.allowed;
}
