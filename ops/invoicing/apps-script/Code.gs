const SCRIPT_STATE_PREFIX = 'annual_invoice_';
const REQUIRED_CONFIG_KEYS = [
  'ZOHO_CLIENT_ID',
  'ZOHO_CLIENT_SECRET',
  'ZOHO_REFRESH_TOKEN',
  'ZOHO_ORG_ID',
  'POSTGRID_API_KEY',
  'POSTGRID_TEMPLATE_ID'
];

function runAnnualPreflight() {
  return runAnnualInvoiceBatch_({ preflightOnly: true, mode: 'TEST' });
}

function runAnnualBatchPreflight() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Another annual invoice run is already active.');
  }

  try {
    const config = loadConfig_('TEST');
    validateConfig_(config, 'TEST');
    const token = getZohoAccessToken_(config);
    const invoiceSummaries = listAnnualInvoices_(config, token);
    const templateHtml = usesApprovedPdfSource_(config) ? '' : fetchPostGridTemplateHtml_(config);
    const invoices = invoiceSummaries.map(invoiceSummary => {
      const invoice = getInvoiceDetails_(config, invoiceSummary.invoice_id, token);
      hydrateInvoiceHomeowners_(config, invoice, token);
      const mergeVariables = buildMergeVariables_(config, invoice);
      const billing = invoice.billing_address || {};
      const missing = [];
      if (!billing.address || !billing.city || !billing.state || !billing.zip) missing.push('billing_address');
      if (!mergeVariables.household_name) missing.push('household_name');
      if (!mergeVariables.lot_number) missing.push('lot_number');
      if (config.annualPdfDriveFolderId && !approvedInvoicePdfExists_(config, invoice)) {
        missing.push('generated_pdf');
      }
      if (missing.length === 0) {
        if (templateHtml) {
          renderInvoiceHtml_(templateHtml, config, invoice, mergeVariables);
        } else {
          validatePdfManifestInvoice_(config, invoice, mergeVariables);
        }
      }
      return {
        invoiceNumber: String(invoice.invoice_number || ''),
        householdName: mergeVariables.household_name,
        lotNumber: mergeVariables.lot_number,
        addressComplete: Boolean(
          billing.address && billing.city && billing.state && billing.zip
        ),
        emailPresent: Boolean(invoice.email),
        deliveryMethod: invoice.email ? 'email_and_post' : 'post_only',
        missing
      };
    });
    const summary = {
      mode: 'TEST',
      billingDate: config.billingDate,
      draftCount: invoices.length,
      readyCount: invoices.filter(invoice => invoice.missing.length === 0).length,
      needsReviewCount: invoices.filter(invoice => invoice.missing.length > 0).length,
      emailQuotaRemaining: MailApp.getRemainingDailyQuota(),
      invoices
    };
    Logger.log(JSON.stringify(summary));
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function getAnnualEmailQuotaStatus() {
  const remaining = MailApp.getRemainingDailyQuota();
  const result = {
    remainingRecipients: remaining,
    checkedAt: new Date().toISOString()
  };
  Logger.log(JSON.stringify(result));
  return result;
}

function exportAnnualBatchManifest() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Another annual invoice run is already active.');
  }

  try {
    const config = loadConfig_('TEST');
    validateConfig_(config, 'TEST');
    if (!config.pdfManifestDriveFolderId) {
      throw new Error('Missing required Script Property: ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID.');
    }
    const token = getZohoAccessToken_(config);
    const invoices = listAnnualInvoices_(config, token).map(summary => {
      const invoice = getInvoiceDetails_(config, summary.invoice_id, token);
      hydrateInvoiceHomeowners_(config, invoice, token);
      return buildPdfManifestInvoice_(config, invoice);
    });
    const manifest = {
      billingDate: config.billingDate,
      generatedAt: new Date().toISOString(),
      invoiceCount: invoices.length,
      invoices
    };
    const filename = `annual-invoice-pdf-manifest-${config.billingDate}.json`;
    const manifestFolder = DriveApp.getFolderById(config.pdfManifestDriveFolderId);
    const manifestBlob = Utilities.newBlob(
      JSON.stringify(manifest, null, 2),
      MimeType.PLAIN_TEXT,
      filename
    );
    GmailApp.sendEmail(
      config.adminEmail,
      `[PRIVATE] ${config.billingDate.slice(0, 4)} annual invoice manifest`,
      'The private annual invoice manifest is attached. Store it in the configured Board Room Manifest folder; do not forward it outside the authorized Board/Treasurer group.',
      { name: `${config.hoaName} Automation`, attachments: [manifestBlob] }
    );
    const result = {
      billingDate: config.billingDate,
      invoiceCount: invoices.length,
      filename,
      sentTo: config.adminEmail,
      targetManifestFolderId: manifestFolder.getId()
    };
    Logger.log(JSON.stringify(result));
    return result;
  } finally {
    lock.releaseLock();
  }
}

function updateZohoMailEvidence_(config, state) {
  if (!state.customerId) return;
  const token = getZohoAccessToken_(config);
  const customFields = [
    [config.postGridLetterIdField, state.postGridLetterId || ''],
    [config.postGridMailStatusField, state.postGridStatus || ''],
    [config.postGridUpdatedAtField, state.postGridUpdatedAt || ''],
    [config.postGridSendDateField, state.postGridSendDate || ''],
    [config.postGridImbStatusField, state.postGridImbStatus || '']
  ];
  const path = `/invoice/v3/contacts/${encodeURIComponent(state.customerId)}`
    + `?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`;
  const payload = {
    custom_fields: customFields
      .filter(([, value]) => value !== '')
      .map(([label, value]) => ({ label, value }))
  };
  if (!payload.custom_fields.length) return;
  const response = UrlFetchApp.fetch(`${config.zohoDomain}${path}`, {
    method: 'put',
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json'
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const data = parseJsonResponse_(response, 'Zoho customer mail evidence update');
  if (data.code !== 0) {
    throw new Error(`Zoho customer mail evidence update error ${data.code}: ${data.message || 'Unknown error'}`);
  }
}

function reconcileAnnualMailStatus() {
  const config = loadConfig_('LIVE');
  validateZohoConfig_(config);
  if (!config.POSTGRID_API_KEY) {
    throw new Error('POSTGRID_API_KEY is required for annual mail reconciliation.');
  }

  const properties = PropertiesService.getScriptProperties();
  const allProperties = properties.getProperties();
  const completed = [];
  const pending = [];
  const enteredMailStream = [];

  for (const [key, value] of Object.entries(allProperties)) {
    if (!key.startsWith(`${SCRIPT_STATE_PREFIX}LIVE_`)) continue;
    const state = JSON.parse(value);
    if (!state.postGridLetterId) continue;
    const letter = getPostGridLetter_(config, state.postGridLetterId);
    state.postGridStatus = letter.status || '';
    state.postGridSendDate = letter.sendDate || '';
    state.postGridUpdatedAt = letter.updatedAt || '';
    state.postGridImbStatus = letter.imbStatus || '';
    saveInvoiceState_(key, state);
    updateZohoMailEvidence_(config, state);
    const detail = `#${state.invoiceNumber} | ${state.postGridLetterId} | ${state.postGridStatus || 'unknown'}`;
    completed.push(detail);
    updateZohoMailEvidence_(config, state);
    if (['entered_mail_stream', 'delivered'].includes(state.postGridStatus)) {
      enteredMailStream.push(detail);
    } else {
      pending.push(detail);
    }
  }

  const summary = [
    'Westminster HOA annual PostGrid reconciliation',
    `Accepted / tracked letters: ${completed.length}`,
    `Entered mail stream or delivered: ${enteredMailStream.length}`,
    '',
    'Mailed evidence:',
    enteredMailStream.join('\n') || 'None yet',
    '',
    'Pending processing:',
    pending.join('\n') || 'None'
  ].join('\n');
  GmailApp.sendEmail(config.adminEmail, 'Westminster HOA Annual PostGrid Mailing Evidence', summary);
  return { accepted: completed.length, mailed: enteredMailStream.length, pending: pending.length };
}

function exportRedactedZohoFieldSample() {
  const config = loadConfig_('TEST');
  validateZohoConfig_(config);
  const token = getZohoAccessToken_(config);
  const invoice = getInvoiceDetails_(config, requireTestInvoiceId_(config, token), token);
  const sample = redactInvoiceSample_(invoice);
  const json = JSON.stringify(sample, null, 2);
  GmailApp.sendEmail(
    config.adminEmail,
    'Zoho Invoice field sample for PostGrid template mapping',
    'The redacted Zoho invoice structure is attached. Review it before configuring production merge variables.',
    {
      attachments: [Utilities.newBlob(json, 'application/json', 'zoho-invoice-redacted-sample.json')]
    }
  );
  return { sentTo: config.adminEmail, fields: Object.keys(sample).sort() };
}

function runAnnualTestInvoice() {
  return runAnnualInvoiceBatch_({ mode: 'TEST' });
}

function runAnnualPostOnlyTestInvoice() {
  return runAnnualInvoiceBatch_({ mode: 'TEST', postOnly: true });
}

function queueAnnualTestBatch() {
  return runAnnualInvoiceBatch_({
    mode: 'TEST',
    allTestInvoices: true,
    queueOnly: true,
    chunked: true
  });
}

function completeAnnualTestBatch() {
  return runAnnualInvoiceBatch_({ mode: 'TEST', allTestInvoices: true, chunked: true });
}

function recoverAnnualTestGmailQuotaSuspense() {
  return recoverGmailQuotaSuspense_('TEST');
}

function runAnnualProductionBatch() {
  return queueAnnualProductionBatch();
}

function queueAnnualProductionBatch() {
  return runAnnualInvoiceBatch_({ mode: 'LIVE', queueOnly: true, chunked: true });
}

function completeAnnualProductionBatch() {
  return runAnnualInvoiceBatch_({ mode: 'LIVE', chunked: true });
}

function recoverAnnualProductionGmailQuotaSuspense() {
  return recoverGmailQuotaSuspense_('LIVE');
}

function recoverGmailQuotaSuspense_(mode) {
  const config = loadConfig_(mode);
  if (mode === 'LIVE') validateConfig_(config, mode);
  const properties = PropertiesService.getScriptProperties();
  const rateLimited = [];
  const skipped = [];

  for (const [key, value] of Object.entries(properties.getProperties())) {
    if (!key.startsWith(`${SCRIPT_STATE_PREFIX}${mode}_`)) continue;
    const state = JSON.parse(value);
    if (state.completed || state.emailStatus !== 'sending') continue;
    if (state.mailStatus !== 'ready' || !state.postGridLetterId) {
      skipped.push(`#${state.invoiceNumber}: mail step is not ready; inspect manually`);
      continue;
    }

    state.emailStatus = 'rate_limited';
    state.emailReason = 'Gmail quota failure confirmed in execution log; safe to retry email later';
    saveInvoiceState_(key, state);
    rateLimited.push(`#${state.invoiceNumber}: email only will retry after quota reset`);
  }

  const result = {
    mode,
    recovered: 0,
    rateLimited: rateLimited.length,
    skipped,
    recoveredInvoices: [],
    rateLimitedInvoices: rateLimited
  };
  Logger.log(JSON.stringify(result));
  return result;
}

function resetAnnualTestRunState() {
  const properties = PropertiesService.getScriptProperties();
  const removed = [];
  for (const key of Object.keys(properties.getProperties())) {
    if (!key.startsWith(`${SCRIPT_STATE_PREFIX}TEST_`)) continue;
    properties.deleteProperty(key);
    removed.push(key);
  }
  return { removed: removed.length };
}

function runAnnualInvoiceBatch_(options) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Another annual invoice run is already active.');
  }

  try {
    const mode = options.mode;
    const config = loadConfig_(mode);
    validateConfig_(config, mode);

    const token = getZohoAccessToken_(config);
    const invoices = listAnnualInvoices_(config, token);
    if (options.preflightOnly) {
      if (invoices.length === 0) {
        throw new Error(`No draft invoices found for ${config.billingDate}.`);
      }
      const invoice = getInvoiceDetails_(config, invoices[0].invoice_id, token);
      hydrateInvoiceHomeowners_(config, invoice, token);
      const templateHtml = usesApprovedPdfSource_(config) ? '' : fetchPostGridTemplateHtml_(config);
      const mergeVariables = buildMergeVariables_(config, invoice);
      if (templateHtml) {
        renderInvoiceHtml_(templateHtml, config, invoice, mergeVariables);
      } else {
        validatePdfManifestInvoice_(config, invoice, mergeVariables);
      }
      return {
        mode,
        billingDate: config.billingDate,
        draftCount: invoices.length,
        sampleInvoiceNumber: invoice.invoice_number,
        templateValid: true
      };
    }

    let selectedInvoices = selectInvoices_(config, invoices, options);
    let remaining = 0;
    if (options.chunked) {
      const eligibleInvoices = selectEligibleChunkInvoices_(
        config,
        selectedInvoices,
        options.queueOnly
      );
      selectedInvoices = eligibleInvoices.slice(0, config.batchChunkSize);
      remaining = Math.max(0, eligibleInvoices.length - selectedInvoices.length);
    }
    if (selectedInvoices.length === 0) {
      throw new Error('No eligible draft invoices were selected for this run.');
    }

    const templateHtml = usesApprovedPdfSource_(config) ? '' : fetchPostGridTemplateHtml_(config);
    const summary = {
      mode,
      billingDate: config.billingDate,
      selected: selectedInvoices.length,
      remaining,
      queued: [],
      completed: [],
      skipped: [],
      needsReview: []
    };

    for (const invoiceSummary of selectedInvoices) {
      const invoice = getInvoiceDetails_(config, invoiceSummary.invoice_id, token);
      processInvoice_(
        config,
        templateHtml,
        invoice,
        summary,
        token,
        options.queueOnly,
        !options.allTestInvoices
      );
      if (mode === 'LIVE') {
        Utilities.sleep(250);
      }
    }

    Logger.log(JSON.stringify(summary));
    try {
      sendRunDigest_(config, summary);
    } catch (error) {
      if (!isGmailQuotaError_(error)) throw error;
      Logger.log(`Annual invoice run digest was not sent because Gmail daily quota was reached: ${summary.mode}`);
    }
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function loadConfig_(mode) {
  const properties = PropertiesService.getScriptProperties();
  const value = key => String(properties.getProperty(key) || '').trim();
  const required = {};
  for (const key of REQUIRED_CONFIG_KEYS) {
    required[key] = value(key);
  }

  const billingDate = value('ANNUAL_BILLING_DATE');
  return {
    ...required,
    mode,
    zohoDomain: value('ZOHO_DOMAIN') || 'https://www.zohoapis.com',
    postGridBaseUrl: value('POSTGRID_BASE_URL') || 'https://api.postgrid.com/print-mail/v1',
    billingDate,
    adminEmail: value('ADMIN_EMAIL') || 'webmaster@westminsterhoa.com',
    testRecipientEmail: value('TEST_RECIPIENT_EMAIL') || 'webmaster@westminsterhoa.com',
    emailFromName: value('EMAIL_FROM_NAME') || 'HOA Board of Directors',
    testInvoiceNumber: value('TEST_INVOICE_NUMBER'),
    testPdfDriveFileId: value('TEST_PDF_DRIVE_FILE_ID'),
    annualPdfDriveFolderId: value('ANNUAL_PDF_DRIVE_FOLDER_ID'),
    pdfManifestDriveFolderId: value('ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID'),
    emailLogoDriveFileId: value('EMAIL_LOGO_DRIVE_FILE_ID'),
    postGridLetterIdField: value('POSTGRID_CUSTOMER_LETTER_ID_FIELD') || 'Last PostGrid Letter ID',
    postGridMailStatusField: value('POSTGRID_CUSTOMER_MAIL_STATUS_FIELD') || 'Last PostGrid Mail Status',
    postGridUpdatedAtField: value('POSTGRID_CUSTOMER_UPDATED_AT_FIELD') || 'Last PostGrid Updated At',
    postGridSendDateField: value('POSTGRID_CUSTOMER_SEND_DATE_FIELD') || 'Last PostGrid Send Date',
    postGridImbStatusField: value('POSTGRID_CUSTOMER_IMB_STATUS_FIELD') || 'Last PostGrid IMB Status',
    primaryHomeownerField: value('PRIMARY_HOMEOWNER_FIELD') || 'Primary Homeowner',
    secondaryHomeownerField: value('SECONDARY_HOMEOWNER_FIELD') || 'Secondary Homeowner',
    lotNumberField: value('LOT_NUMBER_FIELD') || 'LOT',
    noticeDate: value('NOTICE_DATE'),
    boardApprovalDate: value('BOARD_APPROVAL_DATE'),
    reserveCommunicationDate: value('RESERVE_COMMUNICATION_DATE'),
    declarationReference: value('DECLARATION_REFERENCE'),
    budgetSummary: value('BUDGET_SUMMARY'),
    lateFeeTerms: value('LATE_FEE_TERMS'),
    officerName: value('OFFICER_NAME'),
    officerTitle: value('OFFICER_TITLE'),
    hoaName: value('HOA_NAME') || 'Westminster at Crabapple Homeowners Association Inc.',
    hoaAddressLine1: value('HOA_ADDRESS_LINE1'),
    hoaCity: value('HOA_CITY'),
    hoaState: value('HOA_STATE'),
    hoaZip: value('HOA_ZIP'),
    annualAssessmentAmount: numberOrNull_(value('ANNUAL_ASSESSMENT_AMOUNT')),
    priorYearAssessmentAmount: numberOrNull_(value('PRIOR_YEAR_ASSESSMENT_AMOUNT')),
    paymentEmail: value('PAYMENT_EMAIL') || 'treasurer@westminsterhoa.com',
    governanceApproval: value('ANNUAL_RUN_APPROVED'),
    governanceReference: value('GOVERNANCE_REFERENCE'),
    colorPrint: value('POSTGRID_COLOR_PRINT').toLowerCase() === 'true',
    batchChunkSize: numberOrNull_(value('BATCH_CHUNK_SIZE')) || 20
  };
}

function validateConfig_(config, mode) {
  validateZohoConfig_(config);
  if (!config.POSTGRID_API_KEY) {
    throw new Error('Missing required Script Property: POSTGRID_API_KEY');
  }
  if (!usesApprovedPdfSource_(config) && !config.POSTGRID_TEMPLATE_ID) {
    throw new Error('Missing required Script Property: POSTGRID_TEMPLATE_ID');
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(config.billingDate)) {
    throw new Error('ANNUAL_BILLING_DATE must use YYYY-MM-DD.');
  }
  if (!config.hoaAddressLine1 || !config.hoaCity || !config.hoaState || !config.hoaZip) {
    throw new Error('HOA mailing address Script Properties are incomplete.');
  }
  validateFormalNoticeConfig_(config);
  if (!config.annualPdfDriveFolderId || !config.pdfManifestDriveFolderId) {
    throw new Error(
      'Configure both ANNUAL_PDF_DRIVE_FOLDER_ID and ANNUAL_PDF_MANIFEST_DRIVE_FOLDER_ID.'
    );
  }
  if (mode === 'TEST') {
    if (!config.POSTGRID_API_KEY.startsWith('test_sk_')) {
      throw new Error('TEST mode requires a PostGrid test_sk_ key.');
    }
    if (!config.testRecipientEmail) {
      throw new Error('TEST_RECIPIENT_EMAIL is required.');
    }
  } else if (mode === 'LIVE') {
    if (!config.POSTGRID_API_KEY.startsWith('live_sk_')) {
      throw new Error('LIVE mode requires a PostGrid live_sk_ key.');
    }
    if (config.governanceApproval !== 'YES' || !config.governanceReference) {
      throw new Error('LIVE run is blocked until ANNUAL_RUN_APPROVED=YES and GOVERNANCE_REFERENCE are set.');
    }
    if (!config.annualPdfDriveFolderId) {
      throw new Error('LIVE mode requires ANNUAL_PDF_DRIVE_FOLDER_ID.');
    }
  } else {
    throw new Error(`Unsupported run mode: ${mode}`);
  }
}

function validateFormalNoticeConfig_(config) {
  const required = [
    ['NOTICE_DATE', config.noticeDate],
    ['BOARD_APPROVAL_DATE', config.boardApprovalDate],
    ['DECLARATION_REFERENCE', config.declarationReference],
    ['BUDGET_SUMMARY', config.budgetSummary],
    ['LATE_FEE_TERMS', config.lateFeeTerms],
    ['OFFICER_NAME', config.officerName],
    ['OFFICER_TITLE', config.officerTitle]
  ];
  for (const [propertyName, value] of required) {
    if (!value) {
      throw new Error(`Missing required formal-notice Script Property: ${propertyName}`);
    }
  }
}

function validateZohoConfig_(config) {
  for (const key of ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_ORG_ID']) {
    if (!config[key]) {
      throw new Error(`Missing required Script Property: ${key}`);
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(config.billingDate)) {
    throw new Error('ANNUAL_BILLING_DATE must use YYYY-MM-DD.');
  }
}

function listAnnualInvoices_(config, accessToken) {
  const token = accessToken || getZohoAccessToken_(config);
  const path = `/invoice/v3/invoices?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`
    + `&status=draft&date=${encodeURIComponent(config.billingDate)}&per_page=200`;
  const response = zohoRequest_(config, path, 'get', token);
  return response.invoices || [];
}

function requireTestInvoiceId_(config, accessToken) {
  if (!config.testInvoiceNumber) {
    throw new Error('TEST_INVOICE_NUMBER is required before exporting a field sample.');
  }
  const invoices = listAnnualInvoices_(config, accessToken);
  const match = invoices.find(invoice =>
    String(invoice.invoice_number) === config.testInvoiceNumber
  );
  if (!match) {
    throw new Error(`Draft invoice ${config.testInvoiceNumber} was not found on ${config.billingDate}.`);
  }
  return match.invoice_id;
}

function selectInvoices_(config, invoices, options) {
  if (options?.postOnly) {
    const postOnlyInvoices = invoices.filter(invoice => !invoice.email);
    if (!postOnlyInvoices.length) {
      throw new Error('No post-only draft invoices were found for the test run.');
    }
    return [postOnlyInvoices[0]];
  }
  if (config.mode === 'TEST' && !options?.allTestInvoices) {
    if (!config.testInvoiceNumber) {
      throw new Error('TEST_INVOICE_NUMBER is required for the annual preflight.');
    }
    return invoices.filter(invoice =>
      String(invoice.invoice_number) === config.testInvoiceNumber
    );
  }
  return invoices;
}

function selectEligibleChunkInvoices_(config, invoices, queueOnly) {
  return invoices.filter(summary => {
    const raw = PropertiesService.getScriptProperties()
      .getProperty(`${SCRIPT_STATE_PREFIX}${config.mode}_${summary.invoice_id}`);
    if (!raw) return Boolean(queueOnly);
    const state = JSON.parse(raw);
    if (state.completed) return false;
    if (queueOnly) return !state.mailStatus;
    return Boolean(state.postGridLetterId)
      && !['sending'].includes(state.emailStatus);
  });
}

function getInvoiceDetails_(config, invoiceId, accessToken) {
  const token = accessToken || getZohoAccessToken_(config);
  const path = `/invoice/v3/invoices/${encodeURIComponent(invoiceId)}`
    + `?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`;
  const response = zohoRequest_(config, path, 'get', token);
  if (!response.invoice) {
    throw new Error(`Zoho invoice ${invoiceId} returned no detail record.`);
  }
  return response.invoice;
}

function getZohoAccessToken_(config) {
  const response = UrlFetchApp.fetch('https://accounts.zoho.com/oauth/v2/token', {
    method: 'post',
    payload: {
      refresh_token: config.ZOHO_REFRESH_TOKEN,
      client_id: config.ZOHO_CLIENT_ID,
      client_secret: config.ZOHO_CLIENT_SECRET,
      grant_type: 'refresh_token'
    },
    muteHttpExceptions: true
  });
  const data = parseJsonResponse_(response, 'Zoho OAuth');
  if (!data.access_token) {
    throw new Error('Zoho OAuth did not return an access token.');
  }
  return data.access_token;
}

function zohoRequest_(config, path, method, token) {
  const response = UrlFetchApp.fetch(`${config.zohoDomain}${path}`, {
    method,
    headers: { Authorization: `Zoho-oauthtoken ${token}` },
    muteHttpExceptions: true
  });
  const data = parseJsonResponse_(response, 'Zoho Invoice');
  if (data.code !== 0) {
    throw new Error(`Zoho Invoice error ${data.code}: ${data.message || 'Unknown error'}`);
  }
  return data;
}

function fetchPostGridTemplateHtml_(config) {
  const response = UrlFetchApp.fetch(
    `${config.postGridBaseUrl}/templates/${encodeURIComponent(config.POSTGRID_TEMPLATE_ID)}`,
    {
      method: 'get',
      headers: { 'x-api-key': config.POSTGRID_API_KEY },
      muteHttpExceptions: true
    }
  );
  const data = parseJsonResponse_(response, 'PostGrid template');
  if (!data.html) {
    throw new Error(`PostGrid template ${config.POSTGRID_TEMPLATE_ID} returned no HTML.`);
  }
  return data.html;
}

function buildMergeVariables_(config, invoice) {
  const billing = invoice.billing_address || {};
  const lineItems = invoice.line_items || [];
  const invoiceDate = String(invoice.date || config.billingDate);
  const annualTotal = numberOrNull_(invoice.total) ?? config.annualAssessmentAmount;
  const priorAssessment = config.priorYearAssessmentAmount;
  const adjustment = annualTotal != null && priorAssessment != null
    ? annualTotal - priorAssessment
    : null;
  const adjustmentPercent = priorAssessment && adjustment != null
    ? (adjustment / priorAssessment) * 100
    : null;
  const lineItemsHtml = lineItems.map(item => {
    const description = escapeHtml_(`${item.name || ''} ${item.description || ''}`.trim());
    const quantity = escapeHtml_(String(item.quantity || 1));
    const rate = formatMoney_(item.rate);
    const amount = formatMoney_(item.item_total);
    return `<tr><td>${description}</td><td>${quantity}</td><td>$${rate}</td><td>$${amount}</td></tr>`;
  }).join('');
  const contactNames = Array.isArray(invoice._homeownerNames) ? invoice._homeownerNames : [];
  const primaryHomeowner = findInvoiceField_(invoice, config.primaryHomeownerField)
    || contactNames[0]
    || String(invoice.customer_name || '');
  const secondaryHomeowner = findInvoiceField_(invoice, config.secondaryHomeownerField)
    || contactNames.find(name => name.toLowerCase() !== primaryHomeowner.toLowerCase())
    || '';
  const householdName = formatHouseholdName_(primaryHomeowner, secondaryHomeowner);

  return {
    assessment_year: invoiceDate.slice(0, 4),
    invoice_number: String(invoice.invoice_number || ''),
    invoice_id: String(invoice.invoice_id || ''),
    date: invoiceDate,
    due_date: String(invoice.due_date || ''),
    assessment_period: `Jan 1, ${invoiceDate.slice(0, 4)} – Dec 31, ${invoiceDate.slice(0, 4)}`,
    customer_name: String(invoice.customer_name || ''),
    primary_homeowner_name: primaryHomeowner,
    secondary_homeowner_name: secondaryHomeowner,
    household_name: householdName,
    property_address: String(billing.address || ''),
    city_state_zip: `${billing.city || ''}, ${billing.state || ''} ${billing.zip || ''}`.trim(),
    lot_number: String(
      invoice._lotNumber
      || invoice.lot_number
      || findInvoiceField_(invoice, config.lotNumberField)
      || invoice.custom_fields?.lot_number
      || ''
    ),
    line_items_html: lineItemsHtml,
    prior_year_rate: priorAssessment == null ? '' : formatMoney_(priorAssessment),
    adjustment: adjustment == null ? '' : formatMoney_(adjustment),
    adjustment_percentage: adjustmentPercent == null ? '' : `${adjustmentPercent.toFixed(1)}%`,
    annual_assessment: annualTotal == null ? '' : formatMoney_(annualTotal),
    prior_balance: formatMoney_(invoice.balance && invoice.total ? invoice.balance - invoice.total : 0),
    total: annualTotal == null ? '' : formatMoney_(annualTotal),
    amount_due: annualTotal == null ? '' : formatMoney_(annualTotal),
    invoice_url: String(invoice.invoice_url || ''),
    payment_email: String(config.paymentEmail || 'treasurer@westminsterhoa.com'),
    notice_date: String(config.noticeDate || ''),
    approval_date: String(config.boardApprovalDate || ''),
    declaration_reference: String(config.declarationReference || ''),
    budget_summary: String(config.budgetSummary || ''),
    late_fee_terms: String(config.lateFeeTerms || ''),
    officer_name: String(config.officerName || ''),
    officer_title: String(config.officerTitle || ''),
    hoa_name: config.hoaName,
    hoa_address: `${config.hoaAddressLine1}, ${config.hoaCity}, ${config.hoaState} ${config.hoaZip}`,
    hoa_address_line1: config.hoaAddressLine1,
    hoa_city: config.hoaCity,
    hoa_state: config.hoaState,
    hoa_zip: config.hoaZip
  };
}

function buildPdfManifestInvoice_(config, invoice) {
  const billing = invoice.billing_address || {};
  const variables = buildMergeVariables_(config, invoice);
  const required = [
    ['invoiceNumber', variables.invoice_number],
    ['householdName', variables.household_name],
    ['propertyAddress', variables.property_address],
    ['city', billing.city],
    ['state', billing.state],
    ['zip', billing.zip],
    ['lotNumber', variables.lot_number]
  ];
  const missing = required.filter(([, value]) => !String(value || '').trim()).map(([field]) => field);
  if (missing.length) {
    throw new Error(`Invoice ${invoice.invoice_number || invoice.invoice_id} is missing PDF fields: ${missing.join(', ')}.`);
  }
  if (!config.reserveCommunicationDate) {
    throw new Error('Missing required Script Property: RESERVE_COMMUNICATION_DATE.');
  }
  return {
    invoiceId: variables.invoice_id,
    invoiceNumber: variables.invoice_number,
    householdName: variables.household_name,
    propertyAddress: variables.property_address,
    city: String(billing.city || ''),
    state: String(billing.state || ''),
    zip: String(billing.zip || ''),
    lotNumber: variables.lot_number,
    assessmentYear: variables.assessment_year,
    invoiceDate: variables.date,
    dueDate: variables.due_date,
    annualAssessment: variables.annual_assessment,
    priorYearRate: variables.prior_year_rate,
    adjustment: variables.adjustment,
    adjustmentPercentage: variables.adjustment_percentage,
    priorBalance: variables.prior_balance,
    amountDue: variables.amount_due,
    noticeDate: variables.notice_date,
    boardApprovalDate: variables.approval_date,
    reserveCommunicationDate: config.reserveCommunicationDate,
    declarationReference: variables.declaration_reference,
    hoaName: variables.hoa_name,
    hoaAddressLine1: variables.hoa_address_line1,
    hoaCity: variables.hoa_city,
    hoaState: variables.hoa_state,
    hoaZip: variables.hoa_zip
  };
}

function validatePdfManifestInvoice_(config, invoice, mergeVariables) {
  return buildPdfManifestInvoiceFromVariables_(config, invoice, mergeVariables);
}

function buildPdfManifestInvoiceFromVariables_(config, invoice, variables) {
  const billing = invoice.billing_address || {};
  const required = [
    ['invoiceNumber', variables.invoice_number],
    ['householdName', variables.household_name],
    ['propertyAddress', variables.property_address],
    ['city', billing.city],
    ['state', billing.state],
    ['zip', billing.zip],
    ['lotNumber', variables.lot_number]
  ];
  const missing = required.filter(([, value]) => !String(value || '').trim()).map(([field]) => field);
  if (missing.length) {
    throw new Error(`Invoice ${invoice.invoice_number || invoice.invoice_id} is missing PDF fields: ${missing.join(', ')}.`);
  }
  return true;
}

function findInvoiceField_(invoice, configuredLabel) {
  const target = String(configuredLabel || '').trim().toLowerCase();
  if (!target || !Array.isArray(invoice.custom_fields)) return '';
  const field = invoice.custom_fields.find(item =>
    String(item.label || item.field_name || '').trim().toLowerCase() === target
  );
  return field ? String(field.value || '').trim() : '';
}

function hydrateInvoiceHomeowners_(config, invoice, accessToken) {
  if (!invoice.customer_id) return invoice;
  const token = accessToken || getZohoAccessToken_(config);
  const customerPath = `/invoice/v3/contacts/${encodeURIComponent(invoice.customer_id)}`
    + `?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`;
  const customerResponse = zohoRequest_(config, customerPath, 'get', token);
  const customer = customerResponse.contact || {};
  invoice._lotNumber = findInvoiceField_(customer, config.lotNumberField);

  const contactPersonsPath = `/invoice/v3/contacts/${encodeURIComponent(invoice.customer_id)}/contactpersons`
    + `?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`;
  const contactPersonsResponse = zohoRequest_(config, contactPersonsPath, 'get', token);
  const contacts = contactPersonsResponse.contact_persons || contactPersonsResponse.contactpersons || [];
  const names = contacts
    .map(contact => String(
      contact.contact_name
      || contact.contact_person_name
      || [contact.first_name, contact.last_name].filter(Boolean).join(' ')
      || ''
    ).trim())
    .filter(Boolean);
  const customerName = String(invoice.customer_name || '').trim();
  invoice._homeownerNames = names.sort((left, right) => {
    const leftPrimary = customerName && left.toLowerCase() === customerName.toLowerCase();
    const rightPrimary = customerName && right.toLowerCase() === customerName.toLowerCase();
    return Number(rightPrimary) - Number(leftPrimary);
  });
  return invoice;
}

function formatHouseholdName_(primaryName, secondaryName) {
  const primary = String(primaryName || '').trim();
  const secondary = String(secondaryName || '').trim();
  if (!secondary) return primary;
  const primaryParts = primary.split(/\s+/);
  const secondaryParts = secondary.split(/\s+/);
  if (primaryParts.length > 1 && secondaryParts.length > 1) {
    const surname = primaryParts.at(-1);
    if (surname.toLowerCase() === secondaryParts.at(-1).toLowerCase()) {
      return `${primaryParts.slice(0, -1).join(' ')} and ${secondaryParts.slice(0, -1).join(' ')} ${surname}`;
    }
  }
  return `${primary} and ${secondary}`;
}

function redactInvoiceSample_(invoice) {
  const customFields = Array.isArray(invoice.custom_fields)
    ? invoice.custom_fields.map(field => ({
        field_id: field.field_id || field.customfield_id || '',
        label: field.label || field.field_name || '',
        value: field.value ? '[REDACTED_SAMPLE_VALUE]' : ''
      }))
    : invoice.custom_fields && typeof invoice.custom_fields === 'object'
      ? Object.fromEntries(Object.entries(invoice.custom_fields).map(([key, value]) => [
          key,
          value ? '[REDACTED_SAMPLE_VALUE]' : ''
        ]))
      : [];
  const item = (invoice.line_items || [])[0] || {};
  return {
    invoice_id: '[REDACTED_ID]',
    invoice_number: invoice.invoice_number ? '[REDACTED_INVOICE_NUMBER]' : '',
    date: invoice.date || '',
    due_date: invoice.due_date || '',
    customer_id: '[REDACTED_ID]',
    customer_name: '[REDACTED_CUSTOMER]',
    email: invoice.email ? '[REDACTED_EMAIL]' : '',
    invoice_url: invoice.invoice_url ? '[REDACTED_URL]' : '',
    total: invoice.total,
    balance: invoice.balance,
    billing_address: {
      address: invoice.billing_address?.address ? '[REDACTED_STREET]' : '',
      city: invoice.billing_address?.city || '',
      state: invoice.billing_address?.state || '',
      zip: invoice.billing_address?.zip || '',
      country: invoice.billing_address?.country || ''
    },
    line_items_shape: {
      item_id: item.item_id ? '[REDACTED_ID]' : '',
      name: item.name ? '[REDACTED_ITEM_NAME]' : '',
      description: item.description ? '[REDACTED_ITEM_DESCRIPTION]' : '',
      quantity: item.quantity,
      rate: item.rate,
      item_total: item.item_total
    },
    custom_fields: customFields
  };
}

function processInvoice_(
  config,
  templateHtml,
  invoice,
  summary,
  accessToken,
  queueOnly,
  useSingleTestPdf
) {
  const invoiceId = String(invoice.invoice_id);
  const key = `${SCRIPT_STATE_PREFIX}${config.mode}_${invoiceId}`;
  let state = loadInvoiceState_(key, invoice);

  if (state.completed) {
    summary.skipped.push(`#${invoice.invoice_number}: already completed`);
    return;
  }

  hydrateInvoiceHomeowners_(config, invoice, accessToken);
  const mergeVariables = buildMergeVariables_(config, invoice);
  const sourcePdf = resolveApprovedInvoicePdf_(config, invoice, useSingleTestPdf === true);
  const emailHtml = sourcePdf
    ? ''
    : renderInvoiceHtml_(templateHtml, config, invoice, mergeVariables);
  const billing = invoice.billing_address || {};
  const mailingAddressComplete = billing.address && billing.city && billing.state && billing.zip;

  if (!state.mailStatus) {
    if (!mailingAddressComplete) {
      state.mailStatus = 'skipped';
      state.mailReason = 'Missing billing address';
      saveInvoiceState_(key, state);
    } else {
      state.mailStatus = 'creating';
      saveInvoiceState_(key, state);
      state.postGridLetterId = createPostGridLetter_(
        config,
        invoice,
        mergeVariables,
        sourcePdf
      );
      state.mailStatus = 'rendering';
      state.postGridStatus = 'accepted';
      saveInvoiceState_(key, state);
    }
  } else if (state.mailStatus === 'creating') {
    summary.needsReview.push(`#${invoice.invoice_number}: PostGrid outcome is ambiguous; do not retry automatically`);
    return;
  }

  if (queueOnly) {
    if (state.postGridLetterId) {
      summary.queued.push(`#${invoice.invoice_number}: ${state.postGridLetterId}`);
    } else {
      summary.skipped.push(`#${invoice.invoice_number}: ${state.mailReason || 'not queued'}`);
    }
    return;
  }

  let finalPostGridPdf = null;
  if (state.postGridLetterId && state.mailStatus === 'rendering') {
    const letter = waitForPostGridReadyLetter_(config, state.postGridLetterId);
    state.postGridStatus = letter.status || 'ready';
    state.postGridSendDate = letter.sendDate || '';
    state.postGridUpdatedAt = letter.updatedAt || '';
    state.mailStatus = 'ready';
    saveInvoiceState_(key, state);
    finalPostGridPdf = downloadPostGridLetterPdf_(config, letter, invoice);
  } else if (
    state.mailStatus === 'ready'
    && state.postGridLetterId
    && (!state.emailStatus || state.emailStatus === 'rate_limited')
  ) {
    const letter = getPostGridLetter_(config, state.postGridLetterId);
    finalPostGridPdf = downloadPostGridLetterPdf_(config, letter, invoice);
  }

  if (!state.emailStatus || state.emailStatus === 'rate_limited') {
    if (invoice.email && finalPostGridPdf) {
      state.emailStatus = 'sending';
      saveInvoiceState_(key, state);
      try {
        sendInvoiceEmail_(config, invoice, mergeVariables, emailHtml, finalPostGridPdf);
        state.emailStatus = 'sent';
        state.emailReason = '';
      } catch (error) {
        if (!isGmailQuotaError_(error)) throw error;
        state.emailStatus = 'rate_limited';
        state.emailReason = 'Gmail daily send quota reached; safe to retry later';
        saveInvoiceState_(key, state);
        summary.needsReview.push(
          `#${invoice.invoice_number}: Gmail daily quota reached; mail remains ready and only the email will retry`
        );
        return;
      }
    } else if (invoice.email) {
      state.emailStatus = 'skipped';
      state.emailReason = state.mailReason || 'PostGrid final PDF is unavailable';
    } else {
      state.emailStatus = 'skipped';
      state.emailReason = 'Missing email recipient';
    }
    saveInvoiceState_(key, state);
  } else if (state.emailStatus === 'sending') {
    summary.needsReview.push(`#${invoice.invoice_number}: email outcome is ambiguous; do not retry automatically`);
    return;
  }

  if (!state.postGridLetterId || !finalPostGridPdf && state.emailStatus !== 'sent') {
    summary.needsReview.push(
      `#${invoice.invoice_number}: no final PostGrid PDF was available; email and Zoho sent status were not completed`
    );
    return;
  }

  if (config.mode === 'LIVE' && !state.zohoSent) {
    markInvoiceSent_(config, invoiceId, accessToken);
    state.zohoSent = true;
    saveInvoiceState_(key, state);
  }

  state.completed = true;
  state.completedAt = new Date().toISOString();
  saveInvoiceState_(key, state);
  summary.completed.push(
    `#${invoice.invoice_number} (${invoice.customer_name}) | Email: ${state.emailStatus}`
    + ` | PostGrid: ${state.postGridLetterId || state.mailStatus}`
  );
}

function resolveApprovedInvoicePdf_(config, invoice, useSingleTestPdf) {
  if (
    config.mode === 'TEST'
    && useSingleTestPdf === true
    && config.testPdfDriveFileId
  ) {
    return DriveApp.getFileById(config.testPdfDriveFileId).getBlob()
      .setName(`Westminster_HOA_Invoice_${invoice.invoice_number}.pdf`);
  }
  const pdfFolderId = config.annualPdfDriveFolderId;
  if (pdfFolderId) {
    const filename = `Westminster_HOA_Invoice_${invoice.invoice_number}.pdf`;
    const files = DriveApp.getFolderById(pdfFolderId).getFilesByName(filename);
    if (!files.hasNext()) {
      throw new Error(`Generated PDF is missing from Drive: ${filename}`);
    }
    const file = files.next();
    if (files.hasNext()) {
      throw new Error(`Generated PDF filename is not unique in Drive: ${filename}`);
    }
    return file.getBlob().setName(filename);
  }
  return null;
}

function approvedInvoicePdfExists_(config, invoice) {
  const filename = `Westminster_HOA_Invoice_${invoice.invoice_number}.pdf`;
  const pdfFolderId = config.annualPdfDriveFolderId;
  const files = DriveApp.getFolderById(pdfFolderId).getFilesByName(filename);
  if (!files.hasNext()) return false;
  files.next();
  return !files.hasNext();
}

function usesApprovedPdfSource_(config) {
  return Boolean(
    config.annualPdfDriveFolderId
    || config.mode === 'TEST' && config.testPdfDriveFileId
  );
}

function loadInvoiceState_(key, invoice) {
  const raw = PropertiesService.getScriptProperties().getProperty(key);
  if (raw) return JSON.parse(raw);
  return {
    invoiceId: String(invoice.invoice_id),
    invoiceNumber: String(invoice.invoice_number),
    customerId: String(invoice.customer_id || ''),
    emailStatus: null,
    mailStatus: null,
    postGridLetterId: null,
    postGridStatus: 'not_requested',
    postGridSendDate: '',
    postGridUpdatedAt: '',
    postGridImbStatus: '',
    zohoSent: false,
    completed: false
  };
}

function saveInvoiceState_(key, state) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(state));
}

function sendInvoiceEmail_(config, invoice, mergeVariables, renderedHtml, approvedPdf) {
  const recipient = config.mode === 'TEST' ? config.testRecipientEmail : invoice.email;
  const subjectPrefix = config.mode === 'TEST' ? '[TEST] ' : '';
  const pdf = approvedPdf || Utilities.newBlob(renderedHtml, MimeType.HTML, 'invoice.html')
    .getAs(MimeType.PDF)
    .setName(`Westminster_HOA_Invoice_${invoice.invoice_number}.pdf`);
  const plainBody = [
    `Hello ${mergeVariables.household_name || invoice.customer_name || ''},`,
    '',
    `Your Westminster HOA annual assessment notice and invoice #${invoice.invoice_number} is attached.`,
    `Amount due: $${mergeVariables.total}`,
    `Due date: ${mergeVariables.due_date}`,
    `Lot: ${mergeVariables.lot_number || 'Not provided'}`,
    '',
    `Questions: ${config.paymentEmail}`
  ].join('\n');
  const htmlBody = approvedPdf
    ? buildApprovedPdfEmailBody_(config, invoice, mergeVariables, Boolean(config.emailLogoDriveFileId))
    : renderedHtml;
  const options = {
    name: config.emailFromName || 'HOA Board of Directors',
    htmlBody,
    attachments: [pdf]
  };
  if (approvedPdf && config.emailLogoDriveFileId) {
    options.inlineImages = {
      hoaLogo: DriveApp.getFileById(config.emailLogoDriveFileId).getBlob()
        .setName('westminster-hoa-logo.png')
    };
  }

  GmailApp.sendEmail(recipient, subjectPrefix + `${config.hoaName} Invoice #${invoice.invoice_number}`, plainBody, options);
}

function buildApprovedPdfEmailBody_(config, invoice, mergeVariables, includeLogo) {
  const logoHtml = includeLogo
    ? '<img src="cid:hoaLogo" alt="Westminster at Crabapple HOA logo" style="display:block;width:84px;height:auto;margin-bottom:12px;">'
    : '';
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;line-height:1.45;">
      <div style="border-bottom:3px solid #000;padding-bottom:10px;margin-bottom:18px;">
        ${logoHtml}
        <h1 style="margin:0;font-size:16px;">${escapeHtml_(config.hoaName)}</h1>
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;margin-top:6px;">
          ${escapeHtml_(config.hoaAddressLine1)}<br>
          ${escapeHtml_(config.hoaCity)}, ${escapeHtml_(config.hoaState)}<br>
          ${escapeHtml_(config.hoaZip)}
        </div>
      </div>
      <p>Hello ${escapeHtml_(mergeVariables.household_name || invoice.customer_name || '')},</p>
      <p>Attached is your ${escapeHtml_(mergeVariables.assessment_year)} annual assessment invoice. Please contact the Board or Treasurer if you have any questions.</p>
      <table style="border-collapse:collapse;margin:18px 0;min-width:360px;">
        <tr><td style="padding:4px 18px 4px 0;"><strong>Invoice</strong></td><td>${escapeHtml_(invoice.invoice_number)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;"><strong>Amount due</strong></td><td>$${escapeHtml_(mergeVariables.amount_due)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;"><strong>Due date</strong></td><td>${escapeHtml_(mergeVariables.due_date)}</td></tr>
        <tr><td style="padding:4px 18px 4px 0;"><strong>Lot</strong></td><td>${escapeHtml_(mergeVariables.lot_number || 'Not provided')}</td></tr>
      </table>
      <p style="font-size:13px;">Board or Treasurer: ${escapeHtml_(config.paymentEmail)}</p>
    </div>`;
}

function waitForPostGridReadyLetter_(config, letterId) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const letter = getPostGridLetter_(config, letterId);
    if (letter.status === 'ready') {
      if (letter.url) return letter;
      if (attempt === 9) {
        throw new Error(`PostGrid letter ${letterId} is ready but still has no rendered PDF URL.`);
      }
    } else if (letter.status === 'cancelled' || letter.status === 'failed') {
      throw new Error(`PostGrid letter ${letterId} ended with status ${letter.status}.`);
    }
    Utilities.sleep(2000);
  }
  throw new Error(`PostGrid letter ${letterId} did not become ready within 20 seconds.`);
}

function downloadPostGridLetterPdf_(config, letter, invoice) {
  if (!letter || !letter.url) {
    throw new Error(`PostGrid letter ${letter && letter.id ? letter.id : ''} has no rendered PDF URL.`);
  }
  const response = UrlFetchApp.fetch(letter.url, {
    method: 'get',
    muteHttpExceptions: true
  });
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) {
    throw new Error(`PostGrid final PDF download failed with HTTP ${response.getResponseCode()}.`);
  }
  const contentType = response.getHeaders()['Content-Type'] || response.getHeaders()['content-type'] || '';
  const pdf = response.getBlob()
    .setContentType(MimeType.PDF)
    .setName(`Westminster_HOA_Invoice_${invoice.invoice_number}_Mailed.pdf`);
  if (contentType && !String(contentType).toLowerCase().includes('pdf')) {
    console.warn(`PostGrid final letter ${letter.id} returned unexpected Content-Type ${contentType}.`);
  }
  return pdf;
}

function renderInvoiceHtml_(templateHtml, config, invoice, mergeVariables) {
  const escapedVariables = {};
  for (const [key, value] of Object.entries(mergeVariables)) {
    escapedVariables[key] = key === 'line_items_html' ? value : escapeHtml_(value);
  }

  let html = templateHtml;
  for (const [key, value] of Object.entries(escapedVariables)) {
    html = html.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g'), value);
  }
  if (/\{\{[^}]+\}\}/.test(html)) {
    throw new Error('The PostGrid template contains unresolved merge variables.');
  }

  const billing = invoice.billing_address || {};
  const addressOverlay = `
    <div style="position:absolute;top:0.55in;left:0.65in;width:3.25in;font-family:'Courier New',Courier,monospace;font-size:9.5pt;line-height:1.35;color:#1e293b;">
      <div style="font-size:7.5pt;color:#475569;margin-bottom:0.28in;text-decoration:underline;">
        ${escapeHtml_(config.hoaName)} · ${escapeHtml_(config.hoaAddressLine1)} · ${escapeHtml_(config.hoaCity)}, ${escapeHtml_(config.hoaState)} ${escapeHtml_(config.hoaZip)}
      </div>
      <strong>${escapeHtml_(invoice.customer_name)}</strong><br>
      ${escapeHtml_(billing.address)}<br>
      ${escapeHtml_(billing.city)}, ${escapeHtml_(billing.state)} ${escapeHtml_(billing.zip)}
    </div>`;
  return html.includes('</body>') ? html.replace('</body>', `${addressOverlay}</body>`) : html + addressOverlay;
}

function createPostGridLetter_(config, invoice, mergeVariables, approvedPdf) {
  const billing = invoice.billing_address || {};
  const payload = {
    description: `HOA Invoice #${invoice.invoice_number} (${config.mode})`,
    metadata: {
      zoho_invoice_id: String(invoice.invoice_id),
      zoho_invoice_number: String(invoice.invoice_number),
      run_mode: config.mode
    },
    to: {
      firstName: mergeVariables.household_name || invoice.customer_name,
      addressLine1: billing.address,
      city: billing.city,
      provinceOrState: billing.state,
      postalOrZip: billing.zip,
      countryCode: 'US'
    },
    from: {
      companyName: config.hoaName,
      addressLine1: config.hoaAddressLine1,
      city: config.hoaCity,
      provinceOrState: config.hoaState,
      postalOrZip: config.hoaZip,
      countryCode: 'US'
    },
    addressPlacement: 'top_first_page',
    color: config.colorPrint
  };
  if (approvedPdf) {
    const fields = flattenPostGridFormFields_(payload);
    fields.pdf = approvedPdf;
    return postGridMultipartLetter_(config, fields);
  }
  payload.template = config.POSTGRID_TEMPLATE_ID;
  payload.mergeVariables = mergeVariables;
  const response = UrlFetchApp.fetch(`${config.postGridBaseUrl}/letters`, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': config.POSTGRID_API_KEY },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const data = parseJsonResponse_(response, 'PostGrid letter');
  if (!data.id) {
    throw new Error('PostGrid did not return a letter ID.');
  }
  return data.id;
}

function flattenPostGridFormFields_(payload) {
  const fields = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value == null || key === 'mergeVariables' || key === 'template') continue;
    if (typeof value === 'object' && !Array.isArray(value)) {
      for (const [childKey, childValue] of Object.entries(value)) {
        if (childValue != null) fields[`${key}[${childKey}]`] = String(childValue);
      }
    } else {
      fields[key] = String(value);
    }
  }

  return fields;
}

function isGmailQuotaError_(error) {
  const message = String(error && error.message || error || '');
  return /gmail.*quota|service invoked too many times.*email|email.*quota/i.test(message);
}

function postGridMultipartLetter_(config, fields) {
  const boundary = `----WestminsterHoa${Utilities.getUuid()}`;
  const chunks = [];
  for (const [name, value] of Object.entries(fields)) {
    const isBlob = value && typeof value.getBytes === 'function';
    chunks.push(Utilities.newBlob(
      `--${boundary}\r\n`
      + `Content-Disposition: form-data; name="${name}"${isBlob ? `; filename="${value.getName()}"` : ''}\r\n`
      + `Content-Type: ${isBlob ? value.getContentType() : 'text/plain'}\r\n\r\n`
    ).getBytes());
    chunks.push(isBlob ? value.getBytes() : Utilities.newBlob(String(value)).getBytes());
    chunks.push(Utilities.newBlob('\r\n').getBytes());
  }
  chunks.push(Utilities.newBlob(`--${boundary}--\r\n`).getBytes());
  const body = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  const response = UrlFetchApp.fetch(`${config.postGridBaseUrl}/letters`, {
    method: 'post',
    contentType: `multipart/form-data; boundary=${boundary}`,
    headers: { 'x-api-key': config.POSTGRID_API_KEY },
    payload: body,
    muteHttpExceptions: true
  });
  const data = parseJsonResponse_(response, 'PostGrid PDF letter');
  if (!data.id) {
    throw new Error('PostGrid did not return a letter ID for the approved PDF.');
  }
  return data.id;
}

function getPostGridLetter_(config, letterId) {
  const response = UrlFetchApp.fetch(
    `${config.postGridBaseUrl}/letters/${encodeURIComponent(letterId)}`,
    {
      method: 'get',
      headers: { 'x-api-key': config.POSTGRID_API_KEY },
      muteHttpExceptions: true
    }
  );
  return parseJsonResponse_(response, 'PostGrid letter status');
}

function markInvoiceSent_(config, invoiceId, accessToken) {
  const token = accessToken || getZohoAccessToken_(config);
  const path = `/invoice/v3/invoices/${encodeURIComponent(invoiceId)}/status/sent`
    + `?organization_id=${encodeURIComponent(config.ZOHO_ORG_ID)}`;
  zohoRequest_(config, path, 'post', token);
}

function sendRunDigest_(config, summary) {
  const subjectMode = summary.mode === 'TEST' ? '[TEST] ' : '';
  const queued = summary.queued || [];
  const body = [
    `${config.hoaName} annual invoice run`,
    `Billing date: ${summary.billingDate}`,
    `Selected: ${summary.selected}`,
    `Queued: ${queued.length}`,
    `Completed: ${summary.completed.length}`,
    `Skipped: ${summary.skipped.length}`,
    `Needs review: ${summary.needsReview.length}`,
    '',
    'Queued:',
    queued.join('\n') || 'None',
    '',
    'Completed:',
    summary.completed.join('\n') || 'None',
    '',
    'Skipped:',
    summary.skipped.join('\n') || 'None',
    '',
    'Needs review:',
    summary.needsReview.join('\n') || 'None'
  ].join('\n');
  GmailApp.sendEmail(
    config.adminEmail,
    `${subjectMode}${config.hoaName} Annual Invoice Digest - ${summary.billingDate}`,
    body,
    { name: `${config.hoaName} Automation` }
  );
}

function parseJsonResponse_(response, service) {
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    throw new Error(`${service} HTTP ${status}: ${redactResponse_(response.getContentText())}`);
  }
  try {
    return JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error(`${service} returned invalid JSON.`);
  }
}

function redactResponse_(value) {
  return String(value || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(client_secret|refresh_token|access_token|x-api-key)([^,}\\s]*)/gi, '$1[REDACTED]');
}

function escapeHtml_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatMoney_(value) {
  return Number(value || 0).toFixed(2);
}

function numberOrNull_(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
