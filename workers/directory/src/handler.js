export async function handleDirectoryRequest(request, env) {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const submittedPassword = String(body.password || "").trim();

    if (!env.DIRECTORY_PASSWORD || submittedPassword !== env.DIRECTORY_PASSWORD) {
      return Response.json({ error: "Invalid resident directory password." }, { status: 401 });
    }

    const tokenParams = new URLSearchParams({
      refresh_token: env.ZOHO_REFRESH_TOKEN,
      client_id: env.ZOHO_CLIENT_ID,
      client_secret: env.ZOHO_CLIENT_SECRET,
      grant_type: "refresh_token"
    });
    const tokenHost = ["https:/", "zoho.com", "oauth", "v2", "token"].join("/");
    const tokenRes = await fetch(`${tokenHost}?${tokenParams}`, { method: "POST" });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      return Response.json({ error: "Unable to authenticate with directory service." }, { status: 502 });
    }

    const sheetForm = new URLSearchParams({
      method: "worksheet.records.fetch",
      worksheet_name: env.ZOHO_SHEET_WORKSHEET_NAME || "Member Directory (Update May26)"
    });
    const sheetHost = ["https:/", "zoho.com", "api", "v2", env.ZOHO_SHEET_WORKBOOK_ID].join("/");
    const sheetRes = await fetch(sheetHost, {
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
    const residents = (sheetData.records || [])
      .map(record => ({
        name: getField(record, ["Full Name", "Name", "Household / Resident"]),
        address: getField(record, ["Street Address", "Address"]),
        lot: getField(record, ["Lot / Unit", "Lot", "Lot Number", "Unit"]),
        email: getField(record, ["Email", "Email Address"]),
        phone: getField(record, ["Phone", "Phone Number", "Mobile"]),
        type: getField(record, ["Resident Type", "Type", "Household Type"])
      }))
      .filter(resident => resident.name);

    return Response.json(
      { residents, count: residents.length },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json({ error: "Server error loading directory." }, { status: 500 });
  }
}
