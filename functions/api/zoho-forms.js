export async function getZohoFormsAccessToken(env) {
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

export async function uploadZohoFormFile({ accessToken, formId, fieldId, file, uploadId }) {
  const response = await fetch("https://upload.zoho.com/v3/files/formsapi-v1/supload", {
    method: "POST",
    headers: {
      Authorization: `Zoho-oauthtoken ${accessToken}`,
      "upload-id": uploadId,
      "x-form_id": formId,
      "x-field_id": fieldId,
      "x-filename": encodeURIComponent(file.name)
    },
    body: file,
    signal: AbortSignal.timeout(30_000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== "success" || !body.data?.path) {
    throw new Error(`Zoho file upload failed (${body.code || response.status})`);
  }
  return body.data.path;
}
