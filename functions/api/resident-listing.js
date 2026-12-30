const ZOHO_FORM_ID = "1762758000000002013";
const EXPECTED_ACTION = "resident_listing";
const STREET_NAMES = new Set([
  "Knightsbridge Way",
  "Jonquilla Drive",
  "Cathedral Drive",
  "Salisbury Drive",
  "Earl's Court"
]);
const EXPECTED_HOSTNAMES = new Set([
  "westminsterhoa.com",
  "www.westminsterhoa.com",
  "westminster-hoa-portal.westminster-hoa.workers.dev",
  "westminster-hoa-portal-staging.westminster-hoa.workers.dev",
  "localhost",
  "127.0.0.1"
]);

export async function handleResidentListingRequest(request, env) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  }

  const requestUrl = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      if (new URL(origin).host !== requestUrl.host) {
        return json({ error: "Invalid origin." }, 403);
      }
    } catch {
      return json({ error: "Invalid origin." }, 403);
    }
  }
  if (!request.headers.get("Content-Type")?.includes("application/json")) {
    return json({ error: "Expected JSON." }, 415);
  }
  if (Number(request.headers.get("Content-Length") || 0) > 16_384) {
    return json({ error: "Request is too large." }, 413);
  }

  let input;
  try {
    const raw = await request.text();
    if (raw.length > 16_384) return json({ error: "Request is too large." }, 413);
    input = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const validation = validateInput(input);
  if (!validation.ok) return json({ error: validation.error, fields: validation.fields }, 422);

  let verified = false;
  try {
    verified = await verifyTurnstile(input.turnstileToken, env, request);
  } catch (error) {
    console.error("Turnstile verification failed", error);
  }
  if (!verified) return json({ error: "Bot verification failed. Please try again." }, 403);

  try {
    const accessToken = await getZohoAccessToken(env);
    const response = await fetch(`${env.ZOHO_FORMS_API_DOMAIN || "https://www.zohoapis.com"}/forms/v1/forms/${ZOHO_FORM_ID}/records`, {
      method: "POST",
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ data: toZohoRecord(input) }),
      signal: AbortSignal.timeout(15_000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.status !== "success") {
      console.error("Zoho Forms submission failed", {
        status: response.status,
        code: body.code,
        message: body.message
      });
      return json({ error: "The submission could not be saved. Please try again." }, 502);
    }
    return json({ success: true, recordId: body.data?.id });
  } catch (error) {
    console.error("Resident listing submission failed", error);
    return json({ error: "The submission service is temporarily unavailable." }, 502);
  }
}

function validateInput(input) {
  const fields = {};
  const value = key => clean(input?.[key]);
  const required = (key, label) => {
    if (!value(key)) fields[key] = `${label} is required.`;
  };

  required("firstName", "First name");
  required("lastName", "Last name");
  required("email", "Email");
  required("phone", "Phone");
  required("turnstileToken", "Verification");

  if (value("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value("email"))) {
    fields.email = "Enter a valid email address.";
  }
  const phone = value("phone").replace(/\D/g, "");
  if (value("phone") && phone.length !== 10) fields.phone = "Enter a 10-digit phone number.";
  const secondPhone = value("secondPhone").replace(/\D/g, "");
  if (secondPhone && secondPhone.length !== 10) fields.secondPhone = "Enter a 10-digit phone number.";
  if (value("secondEmail") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value("secondEmail"))) {
    fields.secondEmail = "Enter a valid email address.";
  }
  if (value("streetName") && !STREET_NAMES.has(value("streetName"))) {
    fields.streetName = "Select a valid street name.";
  }
  if (value("lot") && !/^\d+$/.test(value("lot"))) fields.lot = "Lot must be a number.";
  for (const key of [
    "firstName", "lastName", "secondFirstName", "secondLastName",
    "streetNumber", "streetName", "lot"
  ]) {
    if (value(key).length > 120) fields[key] = "This value is too long.";
  }
  if (value("email").length > 320 || value("secondEmail").length > 320) {
    fields.email = fields.email || "Email address is too long.";
  }

  return Object.keys(fields).length
    ? { ok: false, error: "Please correct the highlighted fields.", fields }
    : { ok: true };
}

function toZohoRecord(input) {
  const data = {
    Name: {
      Name_First: clean(input.firstName),
      Name_Last: clean(input.lastName)
    },
    PhoneNumber: clean(input.phone).replace(/\D/g, ""),
    Email1: clean(input.email),
    DecisionBox: Boolean(input.wifiConsent),
    DecisionBox2: Boolean(input.smsConsent),
    DecisionBox1: Boolean(input.emailConsent),
    SingleLine1: "Alpharetta",
    SingleLine2: "Georgia",
    SingleLine3: "30004-6732",
    SingleLine4: "United States"
  };
  if (clean(input.secondFirstName) || clean(input.secondLastName)) {
    data.Name1 = {
      Name1_First: clean(input.secondFirstName),
      Name1_Last: clean(input.secondLastName)
    };
  }
  if (clean(input.secondPhone)) data.PhoneNumber1 = clean(input.secondPhone).replace(/\D/g, "");
  if (clean(input.secondEmail)) data.Email = clean(input.secondEmail);
  if (clean(input.lot)) data.Number = Number(clean(input.lot));
  if (clean(input.streetNumber)) data.SingleLine = clean(input.streetNumber);
  if (clean(input.streetName)) data.Dropdown = clean(input.streetName);
  return data;
}

async function verifyTurnstile(token, env, request) {
  if (!env.TURNSTILE_SECRET) {
    console.error("TURNSTILE_SECRET is not configured");
    return false;
  }
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET,
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") || ""
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.success === true &&
    result.action === EXPECTED_ACTION &&
    EXPECTED_HOSTNAMES.has(result.hostname);
}

async function getZohoAccessToken(env) {
  for (const name of ["ZOHO_FORMS_CLIENT_ID", "ZOHO_FORMS_CLIENT_SECRET", "ZOHO_FORMS_REFRESH_TOKEN"]) {
    if (!env[name]) throw new Error(`${name} is not configured`);
  }
  const response = await fetch("https://accounts.zoho.com/oauth/v2/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.ZOHO_FORMS_CLIENT_ID,
      client_secret: env.ZOHO_FORMS_CLIENT_SECRET,
      refresh_token: env.ZOHO_FORMS_REFRESH_TOKEN
    }),
    signal: AbortSignal.timeout(10_000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    throw new Error(`Zoho token refresh failed (${body.error || response.status})`);
  }
  return body.access_token;
}

function clean(value) {
  return String(value || "").trim();
}

function json(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}
