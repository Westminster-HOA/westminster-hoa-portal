---
title: ACC Request Form
description: Submit an architectural or exterior project request to the Westminster at Crabapple Architectural Control Committee.
robots: noindex,nofollow
---

<div class="wm-page-eyebrow"><a href="/">Home</a> / Architectural Control</div>

# ACC Request Form

Submit architectural, exterior, and property-improvement requests through the form below. Processing can take up to 30 days. Include drawings, a property survey, and material or sample details when applicable.

<form id="acc-request-form" class="resident-listing-form acc-request-form">
  <fieldset>
    <legend>Homeowner information</legend>
    <div class="resident-listing-grid">
      <label>
        <span>Email <span aria-hidden="true">*</span></span>
        <input name="email" type="email" autocomplete="email" maxlength="320" required>
      </label>
      <label>
        <span>Phone <span aria-hidden="true">*</span></span>
        <input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="25" required>
      </label>
      <label>
        <span>First name <span aria-hidden="true">*</span></span>
        <input name="firstName" autocomplete="given-name" maxlength="120" required>
      </label>
      <label>
        <span>Last name <span aria-hidden="true">*</span></span>
        <input name="lastName" autocomplete="family-name" maxlength="120" required>
      </label>
      <label>
        <span>Lot</span>
        <input name="lot" inputmode="numeric" pattern="[0-9]*" maxlength="12">
      </label>
      <label>
        <span>Street number <span aria-hidden="true">*</span></span>
        <input name="streetNumber" inputmode="numeric" autocomplete="address-line1" maxlength="20" required>
      </label>
      <label class="resident-listing-street">
        <span>Street name <span aria-hidden="true">*</span></span>
        <select name="streetName" required>
          <option value="">Please select</option>
          <option>Knightsbridge Way</option>
          <option>Jonquilla Drive</option>
          <option>Cathedral Drive</option>
          <option>Salisbury Drive</option>
          <option>Earl's Court</option>
        </select>
      </label>
    </div>
  </fieldset>

  <fieldset>
    <legend>Contractor information <small>optional</small></legend>
    <div class="resident-listing-grid">
      <label>
        <span>Contractor name</span>
        <input name="contractorName" maxlength="160">
      </label>
      <label>
        <span>Contractor phone</span>
        <input name="contractorPhone" type="tel" inputmode="tel" maxlength="25">
      </label>
    </div>
  </fieldset>

  <fieldset>
    <legend>Proposed improvement</legend>
    <label>
      <span>Description of improvement proposed <span aria-hidden="true">*</span></span>
      <textarea name="description" maxlength="5000" rows="6" required></textarea>
    </label>
    <div class="resident-listing-grid">
      <label>
        <span>Proposed start date <span aria-hidden="true">*</span></span>
        <input name="startDate" type="date" required>
      </label>
      <label>
        <span>Proposed completion date <span aria-hidden="true">*</span></span>
        <input name="completionDate" type="date" required>
      </label>
    </div>
  </fieldset>

  <fieldset>
    <legend>Supporting documents</legend>
    <p class="acc-request-help">All submittals should include applicable architectural drawings or pictures, a property survey showing the improvements, and descriptions or samples of materials. You may upload up to five files per category, 20 MB per file.</p>
    <label>
      <span>Architectural drawings or pictures</span>
      <input name="drawings" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx">
    </label>
    <label>
      <span>Property survey showing improvements</span>
      <input name="survey" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx">
    </label>
    <label>
      <span>Material or sample descriptions</span>
      <input name="materials" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.doc,.docx">
    </label>
    <label>
      <span>Describe materials or samples</span>
      <textarea name="materialsDescription" maxlength="5000" rows="4"></textarea>
    </label>
  </fieldset>

  <aside class="acc-request-notice">
    <strong>Important notice</strong>
    <p>Allow 30 days after submission for an ACC response. Before beginning new construction, alterations, modifications, or additions, check with the city and/or county regarding permit requirements.</p>
    <p>The Association and ACC do not assume liability for defects in approved or constructed plans or structures. Approval by the ACC does not replace required permits or other approvals.</p>
  </aside>

  <label class="resident-listing-check acc-request-acknowledgement">
    <input name="acknowledged" type="checkbox" value="true" required>
    <span>
      <strong>I acknowledge that I have read this Approval Request Form in its entirety. <span aria-hidden="true">*</span></strong>
      <small>Westminster at Crabapple homeowner(s) acknowledges that this form has been read and completed in its entirety.</small>
    </span>
  </label>

  <div class="cf-turnstile" data-sitekey="0x4AAAAAAHJqgt7tN_GC617e" data-action="acc_request" data-size="flexible"></div>
  <p id="acc-request-status" class="resident-listing-status" role="status" aria-live="polite"></p>
  <button type="submit" class="directory-primary-button">Submit ACC Request</button>
</form>

<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<script src="/assets/acc-request.js" defer></script>

## Relevant Documents

<div data-relevant-folder=""></div>
