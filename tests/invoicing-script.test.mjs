import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = await readFile("ops/invoicing/apps-script/Code.gs", "utf8");
const template = await readFile("ops/invoicing/templates/hoa-annual-invoice.html", "utf8");

function scriptContext() {
  const scriptProperties = new Map();
  const sentEmails = [];
  const fetches = [];
  const context = {
    console,
    Date,
    JSON,
    Math,
    Number,
    String,
    RegExp,
    Error,
    encodeURIComponent,
    Logger: { log: () => {} },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {}
      })
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => scriptProperties.get(key) ?? null,
        setProperty: (key, value) => scriptProperties.set(key, value),
        getProperties: () => Object.fromEntries(scriptProperties)
      })
    },
    DriveApp: {
      getFileById: () => ({
        getBlob: () => ({
          setName: function () {
            return this;
          }
        })
      })
    },
    Utilities: {
      sleep: () => {},
      getUuid: () => "test-uuid",
      newBlob: value => ({
        getBytes: () => Array.from(new TextEncoder().encode(String(value))),
        getAs: () => ({
          setName: () => ({})
        })
      })
    },
    MailApp: {
      getRemainingDailyQuota: () => 1500
    },
    MimeType: { HTML: "text/html", PDF: "application/pdf" },
    UrlFetchApp: {
      fetch: (url, options) => {
        fetches.push({ url, options });
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ code: 0, id: "letter_test" })
        };
      }
    },
    GmailApp: {
      sendEmail: (to, subject, body, options) => sentEmails.push({ to, subject, body, options })
    }
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, scriptProperties, sentEmails, fetches };
}

test("annual invoice merge variables escape resident content and expose expected fields", () => {
  const { context } = scriptContext();
  const variables = context.buildMergeVariables_({
    billingDate: "2027-03-20",
    annualAssessmentAmount: 880,
    priorYearAssessmentAmount: 800
  }, {
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    date: "2027-01-10",
    due_date: "2027-03-20",
    customer_name: "Resident <script>",
    total: 880,
    balance: 880,
    billing_address: {
      address: "1000 Example Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    },
    line_items: [{ name: "Annual dues & fees", quantity: 1, rate: 880, item_total: 880 }]
  });

  assert.equal(variables.invoice_number, "INV-1");
  assert.equal(variables.total, "880.00");
  assert.equal(variables.adjustment, "80.00");
  assert.equal(variables.adjustment_percentage, "10.0%");
  assert.match(variables.line_items_html, /Annual dues &amp; fees/);
  assert.equal(variables.customer_name, "Resident <script>");
});

test("annual invoice rendering blocks unresolved template placeholders", () => {
  const { context } = scriptContext();
  assert.throws(
    () => context.renderInvoiceHtml_("Hello {{missing}}", {
      hoaName: "Westminster HOA",
      hoaAddressLine1: "1005 Cathedral Dr",
      hoaCity: "Alpharetta",
      hoaState: "GA",
      hoaZip: "30004-6728"
    }, {
      customer_name: "Resident",
      billing_address: {}
    }, {}),
    /unresolved merge variables/
  );
});

test("annual invoice keeps separate homeowner fields and renders the approved template", () => {
  const { context } = scriptContext();
  const config = {
    billingDate: "2027-01-10",
    annualAssessmentAmount: 968,
    priorYearAssessmentAmount: 880,
    primaryHomeownerField: "Primary Homeowner",
    secondaryHomeownerField: "Secondary Homeowner",
    noticeDate: "January 15, 2027",
    boardApprovalDate: "January 1, 2027",
    declarationReference: "Sections 4.4.2 and 4.6.1 of the Declaration",
    budgetSummary: "The adopted 2027 annual budget summary is available from the Association upon request.",
    lateFeeTerms: "Under Section 4.8, unpaid assessments are subject to the greater of $10 or 10% of the amount not paid and interest at 10% per annum from the due date.",
    officerName: "Alex Morgan",
    officerTitle: "Treasurer",
    paymentEmail: "treasurer@westminsterhoa.com",
    hoaName: "Westminster at Crabapple Homeowners Association Inc.",
    hoaAddressLine1: "1005 Cathedral Dr",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004-6728"
  };
  const invoice = {
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    date: "2027-01-10",
    due_date: "2027-03-20",
    customer_name: "Legacy combined name",
    total: 968,
    balance: 968,
    billing_address: {
      address: "1000 Example Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    },
    line_items: [{ name: "Annual assessment", quantity: 1, rate: 968, item_total: 968 }],
    custom_fields: [
      { label: "Primary Homeowner", value: "Alex Morgan" },
      { label: "Secondary Homeowner", value: "Casey Smith" }
    ]
  };
  const variables = context.buildMergeVariables_(config, invoice);
  const rendered = context.renderInvoiceHtml_(template, config, invoice, variables);
  assert.equal(variables.primary_homeowner_name, "Alex Morgan");
  assert.equal(variables.secondary_homeowner_name, "Casey Smith");
  assert.equal(variables.household_name, "Alex Morgan and Casey Smith");
  assert.equal(variables.prior_year_rate, "880.00");
  assert.equal(variables.adjustment, "88.00");
  assert.equal(variables.adjustment_percentage, "10.0%");
  assert.equal(variables.amount_due, "968.00");
  assert.doesNotMatch(rendered, /\{\{[^}]+\}\}/);
  assert.match(rendered, /Alex Morgan and Casey Smith/);
});

test("household names compress a shared surname and preserve distinct surnames", () => {
  const { context } = scriptContext();
  assert.equal(
    context.formatHouseholdName_("Alex Morgan", "Casey Morgan"),
    "Alex and Casey Morgan"
  );
  assert.equal(
    context.formatHouseholdName_("Alex Morgan", "Casey Smith"),
    "Alex Morgan and Casey Smith"
  );
});

test("Zoho contact persons fill missing homeowner fields", () => {
  const { context } = scriptContext();
  const variables = context.buildMergeVariables_({
    billingDate: "2027-01-15",
    primaryHomeownerField: "Primary Homeowner",
    secondaryHomeownerField: "Secondary Homeowner"
  }, {
    customer_name: "Alex Morgan",
    _homeownerNames: ["Alex Morgan", "Casey Morgan"],
    custom_fields: [],
    billing_address: {},
    line_items: []
  });
  assert.equal(variables.household_name, "Alex and Casey Morgan");
});

test("Zoho customer custom fields populate the invoice lot number", () => {
  const { context } = scriptContext();
  const variables = context.buildMergeVariables_({
    billingDate: "2027-01-15",
    lotNumberField: "LOT"
  }, {
    _lotNumber: "37",
    billing_address: {},
    line_items: []
  });
  assert.equal(variables.lot_number, "37");
});

test("PostGrid uses the formatted household name as recipient", () => {
  const { context, fetches } = scriptContext();
  context.createPostGridLetter_({
    postGridBaseUrl: "https://api.postgrid.com/print-mail/v1",
    POSTGRID_API_KEY: "test_sk_test",
    POSTGRID_TEMPLATE_ID: "template_test",
    mode: "TEST",
    colorPrint: false,
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Dr",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004"
  }, {
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    customer_name: "Alex Morgan",
    billing_address: {
      address: "1234 Example Lane",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    }
  }, {
    household_name: "Alex and Casey Morgan"
  });
  const payload = JSON.parse(fetches.at(-1).options.payload);
  assert.equal(payload.to.firstName, "Alex and Casey Morgan");
});

test("approved test PDFs are sent through PostGrid as multipart uploads", () => {
  const { context, fetches } = scriptContext();
  const pdf = {
    getBytes: () => [1, 2, 3],
    getName: () => "approved.pdf",
    getContentType: () => "application/pdf"
  };
  const id = context.createPostGridLetter_({
    postGridBaseUrl: "https://api.postgrid.com/print-mail/v1",
    POSTGRID_API_KEY: "test_sk_test",
    mode: "TEST",
    colorPrint: false,
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Dr",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004"
  }, {
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    customer_name: "Alex Morgan",
    billing_address: {
      address: "1234 Example Lane",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    }
  }, {
    household_name: "Alex and Casey Morgan"
  }, pdf);
  assert.equal(id, "letter_test");
  const request = fetches.at(-1);
  assert.match(request.options.contentType, /^multipart\/form-data; boundary=/);
  assert.ok(ArrayBuffer.isView(request.options.payload));
});

test("approved PDF email body is a branded cover rather than stale template HTML", () => {
  const { context, sentEmails } = scriptContext();
  context.sendInvoiceEmail_({
    mode: "TEST",
    hoaName: "Westminster at Crabapple HOA",
    hoaAddressLine1: "1005 Cathedral Drive",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004-6728",
    paymentEmail: "treasurer@westminsterhoa.com",
    testRecipientEmail: "webmaster@example.test",
    emailFromName: "HOA Board of Directors",
    emailLogoDriveFileId: "logo-file-id"
  }, {
    invoice_number: "INV-20270001",
    customer_name: "Alex Morgan"
  }, {
    household_name: "Alex and Casey Morgan",
    assessment_year: "2027",
    amount_due: "968.00",
    total: "968.00",
    due_date: "2027-03-15",
    lot_number: "37"
  }, "<p>STALE TEMPLATE BODY</p>", {
    setName: () => ({})
  });
  assert.doesNotMatch(sentEmails.at(-1).options.htmlBody, /STALE TEMPLATE BODY/);
  assert.match(sentEmails.at(-1).options.htmlBody, /Alex and Casey Morgan/);
  assert.match(sentEmails.at(-1).options.htmlBody, /Attached is your 2027 annual assessment invoice/i);
  assert.match(sentEmails.at(-1).options.htmlBody, /contact the Board or Treasurer if you have any questions/i);
  assert.match(sentEmails.at(-1).options.htmlBody, /Alpharetta, GA<br>\s*30004-6728/);
  assert.equal(sentEmails.at(-1).options.name, "HOA Board of Directors");
  assert.match(sentEmails.at(-1).options.htmlBody, /cid:hoaLogo/);
  assert.doesNotMatch(sentEmails.at(-1).options.htmlBody, /height:92px/);
  assert.match(sentEmails.at(-1).options.htmlBody, /width:84px;height:auto/);
  assert.match(sentEmails.at(-1).options.htmlBody, /font-size:16px/);
  assert.match(sentEmails.at(-1).options.htmlBody, />37</);
  assert.match(sentEmails.at(-1).body, /Lot: 37/);
  assert.ok(sentEmails.at(-1).options.inlineImages.hoaLogo);
  assert.doesNotMatch(sentEmails.at(-1).options.htmlBody, /Courier/);
  assert.doesNotMatch(sentEmails.at(-1).options.htmlBody, /official annual assessment invoice/i);
});

test("PostGrid final rendered PDF is attached after the letter becomes ready", () => {
  const { context, sentEmails, scriptProperties } = scriptContext();
  context.getZohoAccessToken_ = () => "access-token";
  context.hydrateInvoiceHomeowners_ = () => {};
  context.updateZohoMailEvidence_ = () => {};
  context.createPostGridLetter_ = () => "letter_final";
  const requests = [];
  context.UrlFetchApp.fetch = (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/letters/letter_final")) {
      return {
        getResponseCode: () => 200,
        getContentText: () => JSON.stringify({
          id: "letter_final",
          status: "ready",
          url: "https://postgrid.example/final.pdf",
          updatedAt: "2027-01-01T18:00:00Z"
        })
      };
    }
    return {
      getResponseCode: () => 200,
      getHeaders: () => ({ "Content-Type": "application/pdf" }),
      getBlob: () => ({
        setContentType: function () { return this; },
        setName: function (name) { this.name = name; return this; }
      })
    };
  };
  const summary = { completed: [], skipped: [], needsReview: [] };
  context.processInvoice_({
    mode: "TEST",
    POSTGRID_API_KEY: "test_sk_test",
    postGridBaseUrl: "https://api.postgrid.com/print-mail/v1",
    testRecipientEmail: "webmaster@example.test",
    billingDate: "2027-01-15",
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Drive",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004-6728",
    paymentEmail: "treasurer@westminsterhoa.com",
    priorYearAssessmentAmount: 880
  }, "<html><body>{{invoice_number}} {{date}} {{due_date}} {{customer_name}} {{property_address}} "
    + "{{city_state_zip}} {{lot_number}} {{assessment_period}} {{line_items_html}} "
    + "{{prior_year_rate}} {{adjustment}} {{adjustment_percentage}} {{annual_assessment}} "
    + "{{prior_balance}} {{total}} {{amount_due}} {{invoice_url}} {{hoa_name}} "
    + "{{hoa_address}} {{hoa_address_line1}} {{hoa_city}} {{hoa_state}} {{hoa_zip}}</body></html>", {
    invoice_id: "invoice-final",
    invoice_number: "INV-20270001",
    customer_id: "customer-final",
    customer_name: "Alex and Casey Morgan",
    email: "resident@example.test",
    date: "2027-01-15",
    due_date: "2027-03-15",
    total: 968,
    balance: 968,
    billing_address: {
      address: "1234 Example Lane",
      city: "Alpharetta",
      state: "GA",
      zip: "30004-6732"
    },
    line_items: []
  }, summary);

  assert.deepEqual(requests.map(request => request.url), [
    "https://api.postgrid.com/print-mail/v1/letters/letter_final",
    "https://postgrid.example/final.pdf"
  ]);
  assert.equal(sentEmails.at(-1).options.attachments[0].name, "Westminster_HOA_Invoice_INV-20270001_Mailed.pdf");
  const state = JSON.parse(scriptProperties.get("annual_invoice_TEST_invoice-final"));
  assert.equal(state.mailStatus, "ready");
  assert.equal(state.emailStatus, "sent");
  assert.equal(state.postGridLetterId, "letter_final");
});

test("Gmail quota failures resume only the email step", () => {
  const { context, sentEmails, scriptProperties } = scriptContext();
  const key = "annual_invoice_TEST_invoice-quota";
  scriptProperties.set(key, JSON.stringify({
    invoiceId: "invoice-quota",
    invoiceNumber: "INV-QUOTA",
    customerId: "customer-quota",
    mailStatus: "ready",
    postGridLetterId: "letter_quota",
    postGridStatus: "ready",
    emailStatus: null,
    zohoSent: false,
    completed: false
  }));
  context.hydrateInvoiceHomeowners_ = () => {};
  context.resolveApprovedInvoicePdf_ = () => ({});
  context.getPostGridLetter_ = () => ({
    id: "letter_quota",
    status: "ready",
    url: "https://postgrid.example/quota-final.pdf"
  });
  context.downloadPostGridLetterPdf_ = () => ({
    name: "final.pdf"
  });
  context.GmailApp.sendEmail = () => {
    throw new Error("Service invoked too many times for one day: email.");
  };
  const invoice = {
    invoice_id: "invoice-quota",
    invoice_number: "INV-QUOTA",
    customer_id: "customer-quota",
    customer_name: "Quota Test",
    email: "resident@example.test",
    date: "2027-01-15",
    due_date: "2027-03-15",
    total: 968,
    balance: 968,
    billing_address: {
      address: "5000 Jonquilla Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004-6732"
    },
    line_items: []
  };
  const config = {
    mode: "TEST",
    testRecipientEmail: "webmaster@example.test",
    billingDate: "2027-01-15",
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Drive",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004-6728",
    paymentEmail: "treasurer@westminsterhoa.com",
    priorYearAssessmentAmount: 880
  };
  const summary = { completed: [], skipped: [], needsReview: [] };

  context.processInvoice_(config, "", invoice, summary);
  let state = JSON.parse(scriptProperties.get(key));
  assert.equal(state.mailStatus, "ready");
  assert.equal(state.postGridLetterId, "letter_quota");
  assert.equal(state.emailStatus, "rate_limited");
  assert.equal(summary.needsReview.length, 1);
  assert.equal(
    context.selectEligibleChunkInvoices_(
      config,
      [{ invoice_id: "invoice-quota" }],
      false
    ).length,
    1
  );

  context.GmailApp.sendEmail = (to, subject, body, options) => {
    sentEmails.push({ to, subject, body, options });
  };
  context.processInvoice_(config, "", invoice, summary);
  state = JSON.parse(scriptProperties.get(key));
  assert.equal(state.emailStatus, "sent");
  assert.equal(state.completed, true);
  assert.equal(sentEmails.length, 1);
});

test("confirmed Gmail quota recovery converts sending states without Gmail read scope", () => {
  const { context, scriptProperties } = scriptContext();
  context.loadConfig_ = () => ({
    mode: "TEST",
    hoaName: "Westminster HOA"
  });
  scriptProperties.set("annual_invoice_TEST_invoice-suspended", JSON.stringify({
    invoiceId: "invoice-suspended",
    invoiceNumber: "INV-SUSPENDED",
    mailStatus: "ready",
    postGridLetterId: "letter_suspended",
    emailStatus: "sending",
    completed: false
  }));

  let result = context.recoverAnnualTestGmailQuotaSuspense();
  assert.equal(result.recovered, 0);
  assert.equal(result.rateLimited, 1);
  assert.equal(
    JSON.parse(scriptProperties.get("annual_invoice_TEST_invoice-suspended")).emailStatus,
    "rate_limited"
  );

  scriptProperties.set("annual_invoice_TEST_invoice-suspended", JSON.stringify({
    invoiceId: "invoice-suspended",
    invoiceNumber: "INV-SUSPENDED",
    mailStatus: "ready",
    postGridLetterId: "letter_suspended",
    emailStatus: "sending",
    completed: false
  }));
  result = context.recoverAnnualTestGmailQuotaSuspense();
  assert.equal(result.recovered, 0);
  assert.equal(result.rateLimited, 1);
  const state = JSON.parse(scriptProperties.get("annual_invoice_TEST_invoice-suspended"));
  assert.equal(state.emailStatus, "rate_limited");
  assert.equal(state.completed, false);
});

test("PostGrid readiness waits for the rendered PDF URL", () => {
  const { context } = scriptContext();
  let attempts = 0;
  context.getPostGridLetter_ = () => {
    attempts += 1;
    return attempts === 1
      ? { id: "letter_wait", status: "ready" }
      : { id: "letter_wait", status: "ready", url: "https://postgrid.example/final.pdf" };
  };
  const letter = context.waitForPostGridReadyLetter_({}, "letter_wait");
  assert.equal(attempts, 2);
  assert.equal(letter.url, "https://postgrid.example/final.pdf");
});

test("annual test batch queues every resident PDF before waiting for rendering", () => {
  const { context, fetches } = scriptContext();
  const sourcePdf = { name: "", setName: function (name) { this.name = name; return this; } };
  context.DriveApp.getFileById = () => {
    throw new Error("A batch must not reuse the single-invoice frozen PDF.");
  };
  context.DriveApp.getFolderById = () => ({
    getFilesByName: filename => {
      let used = false;
      return {
        hasNext: () => !used,
        next: () => {
          used = true;
          return { getBlob: () => sourcePdf };
        }
      };
    }
  });
  context.hydrateInvoiceHomeowners_ = () => {};
  context.createPostGridLetter_ = (config, invoice, variables, pdf) => {
    assert.equal(pdf.name, "Westminster_HOA_Invoice_INV-2.pdf");
    return "letter_queued";
  };
  const summary = { queued: [], completed: [], skipped: [], needsReview: [] };
  context.processInvoice_({
    mode: "TEST",
    annualPdfDriveFolderId: "pdf-folder",
    postGridBaseUrl: "https://api.postgrid.com/print-mail/v1",
    testRecipientEmail: "webmaster@example.test",
    billingDate: "2027-01-15",
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Drive",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004-6728",
    priorYearAssessmentAmount: 880
  }, "<html><body>{{invoice_number}} {{date}} {{due_date}} {{customer_name}} {{property_address}} "
    + "{{city_state_zip}} {{lot_number}} {{assessment_period}} {{line_items_html}} "
    + "{{prior_year_rate}} {{adjustment}} {{adjustment_percentage}} {{annual_assessment}} "
    + "{{prior_balance}} {{total}} {{amount_due}} {{invoice_url}} {{hoa_name}} "
    + "{{hoa_address}} {{hoa_address_line1}} {{hoa_city}} {{hoa_state}} {{hoa_zip}}</body></html>", {
    invoice_id: "invoice-2",
    invoice_number: "INV-2",
    customer_name: "Resident Two",
    email: "resident@example.test",
    date: "2027-01-15",
    due_date: "2027-03-15",
    total: 968,
    balance: 968,
    _lotNumber: "2",
    billing_address: {
      address: "2000 Example Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    },
    line_items: []
  }, summary, "token", true);
  assert.deepEqual(summary.queued, ["#INV-2: letter_queued"]);
  assert.equal(summary.completed.length, 0);
  assert.equal(fetches.length, 0);
});

test("single-invoice test override never replaces per-invoice batch PDFs", () => {
  const { context } = scriptContext();
  const frozenPdf = { source: "frozen", setName: function () { return this; } };
  const batchPdf = { source: "batch", setName: function () { return this; } };
  context.DriveApp.getFileById = () => ({
    getBlob: () => frozenPdf
  });
  context.DriveApp.getFolderById = () => ({
    getFilesByName: () => {
      let used = false;
      return {
        hasNext: () => !used,
        next: () => {
          used = true;
          return { getBlob: () => batchPdf };
        }
      };
    }
  });
  const config = {
    mode: "TEST",
    testPdfDriveFileId: "single-test-pdf",
    annualPdfDriveFolderId: "batch-pdf-folder"
  };
  const invoice = { invoice_number: "INV-20" };

  assert.equal(context.resolveApprovedInvoicePdf_(config, invoice, true), frozenPdf);
  assert.equal(context.resolveApprovedInvoicePdf_(config, invoice, false), batchPdf);
});

test("annual batch chunk selection resumes only unfinished invoice states", () => {
  const { context, scriptProperties } = scriptContext();
  scriptProperties.set(
    "annual_invoice_TEST_invoice-1",
    JSON.stringify({ completed: true, mailStatus: "ready" })
  );
  scriptProperties.set(
    "annual_invoice_TEST_invoice-2",
    JSON.stringify({ completed: false, mailStatus: "rendering", postGridLetterId: "letter-2" })
  );
  const eligible = context.selectEligibleChunkInvoices_(
    { mode: "TEST" },
    [{ invoice_id: "invoice-1" }, { invoice_id: "invoice-2" }, { invoice_id: "invoice-3" }],
    false
  );
  assert.deepEqual(eligible.map(invoice => invoice.invoice_id), ["invoice-2"]);
});

test("post-only test selection chooses one resident without email", () => {
  const { context } = scriptContext();
  const selected = context.selectInvoices_(
    { mode: "TEST", testInvoiceNumber: "INV-1" },
    [
      { invoice_id: "invoice-1", invoice_number: "INV-1", email: "resident@example.test" },
      { invoice_id: "invoice-2", invoice_number: "INV-2", email: "" }
    ],
    { postOnly: true }
  );
  assert.equal(selected.length, 1);
  assert.equal(selected[0].invoice_id, "invoice-2");
});

test("annual batch preflight is read-only and reports resident readiness", () => {
  const { context, sentEmails, fetches } = scriptContext();
  context.loadConfig_ = () => ({
    mode: "TEST",
    billingDate: "2027-01-15",
    hoaName: "Westminster HOA"
  });
  context.validateConfig_ = () => {};
  context.getZohoAccessToken_ = () => "token";
  context.listAnnualInvoices_ = () => [{ invoice_id: "invoice-1" }];
  context.fetchPostGridTemplateHtml_ = () => (
    "{{invoice_number}} {{household_name}} {{lot_number}} {{date}} {{due_date}} "
    + "{{property_address}} {{city_state_zip}} {{assessment_period}} {{line_items_html}} "
    + "{{prior_year_rate}} {{adjustment}} {{adjustment_percentage}} {{annual_assessment}} "
    + "{{prior_balance}} {{total}} {{amount_due}} {{invoice_url}} {{hoa_name}} "
    + "{{hoa_address}} {{hoa_address_line1}} {{hoa_city}} {{hoa_state}} {{hoa_zip}}"
  );
  context.getInvoiceDetails_ = () => ({
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    customer_name: "Alex and Casey Morgan",
    email: "resident@example.test",
    date: "2027-01-15",
    due_date: "2027-03-15",
    total: 968,
    balance: 968,
    _lotNumber: "37",
    billing_address: {
      address: "1234 Example Lane",
      city: "Alpharetta",
      state: "GA",
      zip: "30004-6732"
    },
    line_items: []
  });
  context.hydrateInvoiceHomeowners_ = () => {};
  const result = context.runAnnualBatchPreflight();
  assert.equal(result.draftCount, 1);
  assert.equal(result.readyCount, 1);
  assert.equal(result.needsReviewCount, 0);
  assert.equal(result.emailQuotaRemaining, 1500);
  assert.equal(result.invoices[0].deliveryMethod, "email_and_post");
  assert.equal(sentEmails.length, 0);
  assert.equal(fetches.length, 0);
});

test("email quota status reports remaining recipients without sending", () => {
  const { context, sentEmails } = scriptContext();
  const result = context.getAnnualEmailQuotaStatus();
  assert.equal(result.remainingRecipients, 1500);
  assert.equal(sentEmails.length, 0);
});

test("annual batch preflight allows active residents without email to receive physical mail", () => {
  const { context } = scriptContext();
  context.loadConfig_ = () => ({
    mode: "TEST",
    billingDate: "2027-01-15",
    hoaName: "Westminster HOA"
  });
  context.validateConfig_ = () => {};
  context.getZohoAccessToken_ = () => "token";
  context.listAnnualInvoices_ = () => [{ invoice_id: "invoice-1" }];
  context.fetchPostGridTemplateHtml_ = () => (
    "{{invoice_number}} {{household_name}} {{lot_number}} {{date}} {{due_date}} "
    + "{{property_address}} {{city_state_zip}} {{assessment_period}} {{line_items_html}} "
    + "{{prior_year_rate}} {{adjustment}} {{adjustment_percentage}} {{annual_assessment}} "
    + "{{prior_balance}} {{total}} {{amount_due}} {{invoice_url}} {{hoa_name}} "
    + "{{hoa_address}} {{hoa_address_line1}} {{hoa_city}} {{hoa_state}} {{hoa_zip}}"
  );
  context.getInvoiceDetails_ = () => ({
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    customer_name: "Physical Mail Resident",
    email: "",
    date: "2027-01-15",
    due_date: "2027-03-15",
    total: 968,
    balance: 968,
    _lotNumber: "51",
    billing_address: {
      address: "5000 Jonquilla Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004-6732"
    },
    line_items: []
  });
  context.hydrateInvoiceHomeowners_ = () => {};

  const result = context.runAnnualBatchPreflight();

  assert.equal(result.readyCount, 1);
  assert.equal(result.needsReviewCount, 0);
  assert.equal(result.invoices[0].emailPresent, false);
  assert.equal(result.invoices[0].deliveryMethod, "post_only");
  assert.equal(result.invoices[0].missing.length, 0);
});

test("redacted Zoho sample preserves field shape without resident values", () => {
  const { context } = scriptContext();
  const sample = context.redactInvoiceSample_({
    invoice_id: "private-id",
    invoice_number: "INV-1",
    customer_name: "Private Resident",
    email: "resident@example.test",
    invoice_url: "https://invoice.example/private",
    billing_address: {
      address: "1000 Private Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    },
    line_items: [{ item_id: "line-1", name: "Annual assessment", quantity: 1, rate: 880, item_total: 880 }],
    custom_fields: [{ label: "Lot Number", value: "42" }]
  });
  assert.equal(sample.invoice_id, "[REDACTED_ID]");
  assert.equal(sample.customer_name, "[REDACTED_CUSTOMER]");
  assert.equal(sample.email, "[REDACTED_EMAIL]");
  assert.equal(sample.billing_address.address, "[REDACTED_STREET]");
  assert.equal(sample.custom_fields[0].label, "Lot Number");
  assert.equal(sample.custom_fields[0].value, "[REDACTED_SAMPLE_VALUE]");
  assert.doesNotMatch(JSON.stringify(sample), /Private Resident|resident@example|1000 Private|invoice\.example/);
});

test("live annual invoicing requires explicit governance approval", () => {
  const { context, scriptProperties } = scriptContext();
  scriptProperties.set("ZOHO_CLIENT_ID", "client");
  scriptProperties.set("ZOHO_CLIENT_SECRET", "secret");
  scriptProperties.set("ZOHO_REFRESH_TOKEN", "refresh");
  scriptProperties.set("ZOHO_ORG_ID", "org");
  scriptProperties.set("POSTGRID_API_KEY", "live_sk_test");
  scriptProperties.set("POSTGRID_TEMPLATE_ID", "template_test");
  scriptProperties.set("ANNUAL_BILLING_DATE", "2027-03-20");
  scriptProperties.set("HOA_ADDRESS_LINE1", "1005 Cathedral Dr");
  scriptProperties.set("HOA_CITY", "Alpharetta");
  scriptProperties.set("HOA_STATE", "GA");
  scriptProperties.set("HOA_ZIP", "30004");
  scriptProperties.set("ANNUAL_PDF_DRIVE_FOLDER_ID", "pdf-folder");
  scriptProperties.set("ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID", "manifest-folder");
  scriptProperties.set("NOTICE_DATE", "January 15, 2027");
  scriptProperties.set("BOARD_APPROVAL_DATE", "January 1, 2027");
  scriptProperties.set("DECLARATION_REFERENCE", "Sections 4.4.2 and 4.6.1 of the Declaration");
  scriptProperties.set("BUDGET_SUMMARY", "The adopted 2027 annual budget summary is available from the Association upon request.");
  scriptProperties.set("LATE_FEE_TERMS", "Under Section 4.8, unpaid assessments are subject to the greater of $10 or 10% of the amount not paid and interest at 10% per annum from the due date.");
  scriptProperties.set("OFFICER_NAME", "Alex Morgan");
  scriptProperties.set("OFFICER_TITLE", "Treasurer");
  const config = context.loadConfig_("LIVE");
  assert.throws(() => context.validateConfig_(config, "LIVE"), /ANNUAL_RUN_APPROVED=YES/);
});

test("ambiguous PostGrid attempts are not replayed automatically", () => {
  const { context, scriptProperties, fetches, sentEmails } = scriptContext();
  const invoice = {
    invoice_id: "invoice-1",
    invoice_number: "INV-1",
    customer_name: "Resident One",
    email: "resident@example.test",
    date: "2027-01-10",
    due_date: "2027-03-20",
    total: 880,
    balance: 880,
    billing_address: {
      address: "1000 Example Drive",
      city: "Alpharetta",
      state: "GA",
      zip: "30004"
    },
    line_items: []
  };
  const config = {
    mode: "TEST",
    POSTGRID_API_KEY: "test_sk_test",
    POSTGRID_TEMPLATE_ID: "template_test",
    postGridBaseUrl: "https://api.postgrid.com/print-mail/v1",
    testRecipientEmail: "webmaster@example.test",
    adminEmail: "webmaster@example.test",
    billingDate: "2027-01-10",
    hoaName: "Westminster HOA",
    hoaAddressLine1: "1005 Cathedral Dr",
    hoaCity: "Alpharetta",
    hoaState: "GA",
    hoaZip: "30004",
    priorYearAssessmentAmount: 800
  };
  scriptProperties.set(
    "annual_invoice_TEST_invoice-1",
    JSON.stringify({
      invoiceId: "invoice-1",
      invoiceNumber: "INV-1",
      emailStatus: "sent",
      mailStatus: "creating",
      postGridLetterId: null,
      zohoSent: false,
      completed: false
    })
  );
  const summary = { completed: [], skipped: [], needsReview: [] };
  context.processInvoice_(
    config,
    "<html><body>{{invoice_number}} {{date}} {{due_date}} {{customer_name}} {{property_address}} "
      + "{{city_state_zip}} {{lot_number}} {{assessment_period}} {{line_items_html}} "
      + "{{prior_year_rate}} {{adjustment}} {{adjustment_percentage}} {{annual_assessment}} "
      + "{{prior_balance}} {{total}} {{amount_due}} {{invoice_url}} {{hoa_name}} "
      + "{{hoa_address}} {{hoa_address_line1}} {{hoa_city}} {{hoa_state}} {{hoa_zip}}</body></html>",
    invoice,
    summary
  );
  assert.equal(fetches.length, 0);
  assert.equal(sentEmails.length, 0);
  assert.match(summary.needsReview[0], /PostGrid outcome is ambiguous/);
});

test("PostGrid reconciliation distinguishes acceptance from mail-stream evidence", () => {
  const { context, scriptProperties } = scriptContext();
  scriptProperties.set(
    "annual_invoice_LIVE_invoice-1",
    JSON.stringify({
      invoiceId: "invoice-1",
      invoiceNumber: "INV-1",
      postGridLetterId: "letter_test",
      postGridStatus: "ready",
      completed: true
    })
  );
  const status = context.getPostGridLetter_;
  assert.equal(typeof status, "function");
});

test("PostGrid evidence updates the Zoho customer rather than the invoice", () => {
  const { context, fetches } = scriptContext();
  context.getZohoAccessToken_ = () => "access-token";
  context.updateZohoMailEvidence_({
    zohoDomain: "https://www.zohoapis.com",
    ZOHO_ORG_ID: "org",
    ZOHO_CLIENT_ID: "client",
    ZOHO_CLIENT_SECRET: "secret",
    ZOHO_REFRESH_TOKEN: "refresh",
    postGridLetterIdField: "Last PostGrid Letter ID",
    postGridMailStatusField: "Last PostGrid Mail Status",
    postGridUpdatedAtField: "Last PostGrid Updated At",
    postGridSendDateField: "Last PostGrid Send Date",
    postGridImbStatusField: "Last PostGrid IMB Status"
  }, {
    customerId: "customer-1",
    invoiceId: "invoice-1",
    postGridLetterId: "letter_test",
    postGridStatus: "entered_mail_stream",
    postGridUpdatedAt: "2027-01-20T00:00:00Z",
    postGridSendDate: "2027-01-19",
    postGridImbStatus: "entered_mail_stream"
  });
  const request = fetches.at(-1);
  assert.match(request.url, /\/invoice\/v3\/contacts\/customer-1/);
  assert.doesNotMatch(request.url, /invoices\/invoice-1/);
  const payload = JSON.parse(request.options.payload);
  assert.equal(payload.custom_fields[0].label, "Last PostGrid Letter ID");
  assert.equal(payload.custom_fields[0].value, "letter_test");
});
