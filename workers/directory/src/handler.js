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
      }, { headers: { "Cache-Control": "no-store", "X-Staging-Fixture": "true" } });
    }

    const tokenParams = new URLSearchParams({
      refresh_token: env.ZOHO_REFRESH_TOKEN,
      client_id: env.ZOHO_CLIENT_ID,
      client_secret: env.ZOHO_CLIENT_SECRET,
      grant_type: "refresh_token"
    });
    const tokenRes = await fetch(`https://accounts.zoho.com/oauth/v2/token?${tokenParams}`, {
      method: "POST"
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

    return Response.json(
      { residents, count: residents.length },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return Response.json({ error: "Server error loading directory." }, { status: 500 });
  }
}
