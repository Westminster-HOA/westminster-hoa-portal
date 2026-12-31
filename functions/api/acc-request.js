import { getZohoFormsAccessToken, uploadZohoFormFile } from "./zoho-forms.js";
import { logEvent } from "../../src/structured-log.js";

const FORM_ID = "1762758000000003067";
const EXPECTED_ACTION = "acc_request";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 5;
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
const FILE_FIELDS = {
  drawings: { apiName: "FileUpload", fieldId: "1762758000000003469" },
  survey: { apiName: "FileUpload1", fieldId: "1762758000000003483" },
  materials: { apiName: "FileUpload2", fieldId: "1762758000000003497" }
};

export async function handleAccRequest(request, env) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, { Allow: "POST" });
  }
  const requestUrl = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin) {
    try {
      if (new URL(origin).host !== requestUrl.host) return json({ error: "Invalid origin." }, 403);
    } catch {
      return json({ error: "Invalid origin." }, 403);
    }
  }
  if (!request.headers.get("Content-Type")?.includes("multipart/form-data")) {
    return json({ error: "Expected multipart form data." }, 415);
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Invalid form submission." }, 400);
  }
  const validation = validateInput(form);
  if (!validation.ok) return json({ error: validation.error, fields: validation.fields }, 422);

  let verified = false;
  try {
    verified = await verifyTurnstile(clean(form.get("turnstileToken")), env, request);
  } catch (error) {
    logEvent("error", "forms.acc.turnstile_failed", { service: "forms", error });
  }
  if (!verified) return json({ error: "Bot verification failed. Please try again." }, 403);

  try {
    const accessToken = await getZohoFormsAccessToken(env);
    const data = toZohoRecord(form);
    const uploadId = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
    let uploadIndex = 0;
    for (const [field, config] of Object.entries(FILE_FIELDS)) {
      const files = form.getAll(field).filter(value => value instanceof File && value.size > 0);
      if (!files.length) continue;
      data[config.apiName] = await Promise.all(files.map(async file => {
        uploadIndex += 1;
        const path = await uploadZohoFormFile({
          accessToken,
          formId: FORM_ID,
          fieldId: config.fieldId,
          file,
          uploadId: `${uploadId}${uploadIndex}`.slice(-10)
        });
        return { path };
      }));
    }
    const response = await fetch(`https://www.zohoapis.com/forms/v1/forms/${FORM_ID}/records`, {
      method: "POST",
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ data }),
      signal: AbortSignal.timeout(20_000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.status !== "success") {
      logEvent("error", "forms.acc.zoho_rejected", {
        service: "forms",
        status: response.status,
        code: body.code
      });
      return json({ error: "The ACC request could not be saved. Please try again." }, 502);
    }
    return json({ success: true, recordId: body.data?.id });
  } catch (error) {
    logEvent("error", "forms.acc.submission_failed", { service: "forms", error });
    return json({ error: "The submission service is temporarily unavailable." }, 502);
  }
}

function validateInput(form) {
  const fields = {};
  const text = key => clean(form.get(key));
  const required = (key, label) => {
    if (!text(key)) fields[key] = `${label} is required.`;
  };
  for (const [key, label] of [
    ["email", "Email"],
    ["firstName", "First name"],
    ["lastName", "Last name"],
    ["streetNumber", "Street number"],
    ["streetName", "Street name"],
    ["phone", "Phone"],
    ["description", "Description"],
    ["startDate", "Proposed start date"],
    ["completionDate", "Proposed completion date"],
    ["turnstileToken", "Verification"]
  ]) required(key, label);

  if (text("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text("email"))) {
    fields.email = "Enter a valid email address.";
  }
  if (text("phone").replace(/\D/g, "").length !== 10) fields.phone = "Enter a 10-digit phone number.";
  if (text("contractorPhone") && text("contractorPhone").replace(/\D/g, "").length !== 10) {
    fields.contractorPhone = "Enter a 10-digit phone number.";
  }
  if (text("streetName") && !STREET_NAMES.has(text("streetName"))) fields.streetName = "Select a valid street name.";
  if (text("lot") && !/^\d+$/.test(text("lot"))) fields.lot = "Lot must be a number.";
  if (text("startDate") && text("completionDate") && text("completionDate") < text("startDate")) {
    fields.completionDate = "Completion date must be on or after the start date.";
  }
  if (form.get("acknowledged") !== "true") fields.acknowledged = "Acknowledgement is required.";
  for (const key of Object.keys(FILE_FIELDS)) {
    const files = form.getAll(key).filter(value => value instanceof File && value.size > 0);
    if (files.length > MAX_FILES) fields[key] = `Upload no more than ${MAX_FILES} files.`;
    if (files.some(file => file.size > MAX_FILE_SIZE)) fields[key] = "Each file must be 20 MB or smaller.";
  }
  return Object.keys(fields).length
    ? { ok: false, error: "Please correct the highlighted fields.", fields }
    : { ok: true };
}

function toZohoRecord(form) {
  const data = {
    Email: clean(form.get("email")),
    Name: {
      Name_First: clean(form.get("firstName")),
      Name_Last: clean(form.get("lastName"))
    },
    SingleLine: clean(form.get("streetNumber")),
    Dropdown: clean(form.get("streetName")),
    PhoneNumber: clean(form.get("phone")).replace(/\D/g, ""),
    MultiLine: clean(form.get("description")),
    Date: clean(form.get("startDate")),
    Date1: clean(form.get("completionDate")),
    MultiLine1: clean(form.get("materialsDescription")),
    DecisionBox: form.get("acknowledged") === "true",
    SingleLine2: "Web Form Request",
    SingleLine3: "ACC Approval Request"
  };
  if (clean(form.get("lot"))) data.Number = Number(clean(form.get("lot")));
  if (clean(form.get("contractorName"))) data.SingleLine1 = clean(form.get("contractorName"));
  if (clean(form.get("contractorPhone"))) data.PhoneNumber1 = clean(form.get("contractorPhone")).replace(/\D/g, "");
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
