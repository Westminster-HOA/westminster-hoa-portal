import { getZohoFormsAccessToken } from "./zoho-forms.js";
import { logEvent } from "../../src/structured-log.js";

const FORM_ID = "1762758000000021005";
const EXPECTED_ACTION = "violation_report";
const STREETS = new Set([
  "Knightsbridge Way",
  "Jonquilla Drive",
  "Cathedral Drive",
  "Salisbury Drive",
  "Earl's Court"
]);
const PROVISIONS = new Set([
  "Temporary Structures or Trailers",
  "Trees Addition or Removal",
  "Nuisances",
  "Livestock or Exotic Animal(s)",
  "Land Use or Construction",
  "Architectual Control",
  "Lot Area and/or Width Violation",
  "Easements",
  "Signs",
  "Garbage and/or Refuse Disposal",
  "Sidewalks"
]);
const EXPECTED_HOSTNAMES = new Set([
  "westminsterhoa.com",
  "www.westminsterhoa.com",
  "westminster-hoa-portal.westminster-hoa.workers.dev",
  "westminster-hoa-portal-staging.westminster-hoa.workers.dev",
  "localhost",
  "127.0.0.1"
]);

export async function handleViolationReport(request, env) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  }
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      if (new URL(origin).host !== new URL(request.url).host) {
        return json({ error: "Invalid origin." }, 403);
      }
    } catch {
      return json({ error: "Invalid origin." }, 403);
    }
  }
  if (!request.headers.get("Content-Type")?.includes("application/json")) {
    return json({ error: "Expected JSON." }, 415);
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
    verified = await verifyTurnstile(clean(input.turnstileToken), env, request);
  } catch (error) {
    logEvent("error", "forms.violation.turnstile_failed", { service: "forms", error });
  }
  if (!verified) return json({ error: "Bot verification failed. Please try again." }, 403);

  try {
    const accessToken = await getZohoFormsAccessToken(env);
    const response = await fetch(`${env.ZOHO_FORMS_API_DOMAIN || "https://www.zohoapis.com"}/forms/v1/forms/${FORM_ID}/records`, {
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
      logEvent("error", "forms.violation.zoho_rejected", {
        service: "forms",
        status: response.status,
        code: body.code
      });
      return json({ error: "The violation report could not be saved. Please try again." }, 502);
    }
    return json({ success: true, recordId: body.data?.id });
  } catch (error) {
    logEvent("error", "forms.violation.submission_failed", { service: "forms", error });
    return json({ error: "The submission service is temporarily unavailable." }, 502);
  }
}

function validateInput(input) {
  const fields = {};
  const required = (key, label) => {
    if (!clean(input?.[key])) fields[key] = `${label} is required.`;
  };
  for (const [key, label] of [
    ["propertyNumber", "Property street number"],
    ["propertyStreet", "Property street name"],
    ["nature", "Nature of violation"],
    ["violationDate", "Date of violation"],
    ["provision", "Covenant provision"],
    ["reportedBefore", "Previous report response"],
    ["repeatViolation", "Repeat violation response"],
    ["turnstileToken", "Verification"]
  ]) required(key, label);

  if (clean(input?.reporterEmail) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(input.reporterEmail))) {
    fields.reporterEmail = "Enter a valid email address.";
  }
  if (clean(input?.reporterStreet) && !STREETS.has(clean(input.reporterStreet))) {
    fields.reporterStreet = "Select a valid street name.";
  }
  if (!STREETS.has(clean(input?.propertyStreet))) fields.propertyStreet = "Select a valid street name.";
  if (!PROVISIONS.has(clean(input?.provision))) fields.provision = "Select a valid covenant provision.";
  if (!["Yes", "No"].includes(clean(input?.reportedBefore))) fields.reportedBefore = "Select Yes or No.";
  if (!["Yes", "No"].includes(clean(input?.repeatViolation))) fields.repeatViolation = "Select Yes or No.";
  if (clean(input?.propertyNumber) && !/^\d+$/.test(clean(input.propertyNumber))) {
    fields.propertyNumber = "Street number must be numeric.";
  }
  if (clean(input?.reporterNumber) && !/^\d+$/.test(clean(input.reporterNumber))) {
    fields.reporterNumber = "Street number must be numeric.";
  }
  if (clean(input?.nature).length > 5000) fields.nature = "Description is too long.";

  return Object.keys(fields).length
    ? { ok: false, error: "Please correct the highlighted fields.", fields }
    : { ok: true };
}

function toZohoRecord(input) {
  const data = {
    Number1: Number(clean(input.propertyNumber)),
    Dropdown1: clean(input.propertyStreet),
    MultiLine: clean(input.nature),
    Date: clean(input.violationDate),
    Dropdown2: clean(input.provision),
    Radio: clean(input.reportedBefore),
    Radio1: clean(input.repeatViolation)
  };
  if (clean(input.reporterFirstName) || clean(input.reporterLastName)) {
    data.Name = {
      Name_First: clean(input.reporterFirstName),
      Name_Last: clean(input.reporterLastName)
    };
  }
  if (clean(input.reporterEmail)) data.Email = clean(input.reporterEmail);
  if (clean(input.reporterNumber)) data.Number = Number(clean(input.reporterNumber));
  if (clean(input.reporterStreet)) data.Dropdown = clean(input.reporterStreet);
  return data;
}

async function verifyTurnstile(token, env, request) {
  if (!env.TURNSTILE_SECRET) throw new Error("TURNSTILE_SECRET is not configured");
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

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function json(body, status = 200, extraHeaders = {}) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}
