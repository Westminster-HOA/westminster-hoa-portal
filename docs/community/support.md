---
title: Report a Violation
description: Report a possible covenant or community-policy violation to the Westminster at Crabapple Board of Directors.
robots: noindex,nofollow
---

<div class="wm-page-eyebrow"><a href="/">Home</a> / Community</div>

# Report a Violation

Please review the Westminster at Crabapple [Covenants, Conditions, and Restrictions (CC&Rs)](/governance/ccrs/) before submitting a violation. Malicious, harmful, knowingly incorrect, or abusive reports may result in suspension of the ability to submit future reports.

<aside class="acc-request-notice">
  <strong>You may submit anonymously.</strong>
  <p>If you do, the Association will not be able to contact you with follow-up questions or a resolution.</p>
</aside>

<form id="violation-report-form" class="resident-listing-form">
  <fieldset>
    <legend>Your contact information <small>optional</small></legend>
    <div class="resident-listing-grid">
      <label>
        <span>First name</span>
        <input name="reporterFirstName" maxlength="120">
      </label>
      <label>
        <span>Last name</span>
        <input name="reporterLastName" maxlength="120">
      </label>
      <label>
        <span>Email</span>
        <input name="reporterEmail" type="email" maxlength="320">
      </label>
      <label>
        <span>Street number</span>
        <input name="reporterNumber" inputmode="numeric" pattern="[0-9]*" maxlength="20">
      </label>
      <label class="resident-listing-street">
        <span>Street name</span>
        <select name="reporterStreet">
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
    <legend>Property and violation</legend>
    <div class="resident-listing-grid">
      <label>
        <span>Property street number <span aria-hidden="true">*</span></span>
        <input name="propertyNumber" inputmode="numeric" pattern="[0-9]*" maxlength="20" required>
      </label>
      <label>
        <span>Property street name <span aria-hidden="true">*</span></span>
        <select name="propertyStreet" required>
          <option value="">Please select</option>
          <option>Knightsbridge Way</option>
          <option>Jonquilla Drive</option>
          <option>Cathedral Drive</option>
          <option>Salisbury Drive</option>
          <option>Earl's Court</option>
        </select>
      </label>
      <label>
        <span>Date of violation <span aria-hidden="true">*</span></span>
        <input name="violationDate" type="date" required>
      </label>
    </div>
    <label>
      <span>Nature of violation <span aria-hidden="true">*</span></span>
      <textarea name="nature" rows="6" maxlength="5000" required></textarea>
    </label>
    <label>
      <span>Covenant provision <span aria-hidden="true">*</span></span>
      <select name="provision" required>
        <option value="">Select an option</option>
        <option>Temporary Structures or Trailers</option>
        <option>Trees Addition or Removal</option>
        <option>Nuisances</option>
        <option>Livestock or Exotic Animal(s)</option>
        <option>Land Use or Construction</option>
        <option>Architectual Control</option>
        <option>Lot Area and/or Width Violation</option>
        <option>Easements</option>
        <option>Signs</option>
        <option>Garbage and/or Refuse Disposal</option>
        <option>Sidewalks</option>
      </select>
    </label>
    <fieldset class="resident-listing-consents">
      <legend>Report history</legend>
      <p>Have you reported this violation previously?</p>
      <label class="resident-listing-radio"><input name="reportedBefore" type="radio" value="Yes" required> Yes</label>
      <label class="resident-listing-radio"><input name="reportedBefore" type="radio" value="No"> No</label>
      <p>Is this a repeat violation on this property?</p>
      <label class="resident-listing-radio"><input name="repeatViolation" type="radio" value="Yes" required> Yes</label>
      <label class="resident-listing-radio"><input name="repeatViolation" type="radio" value="No"> No</label>
    </fieldset>
  </fieldset>

  <div class="cf-turnstile" data-sitekey="0x4AAAAAAHJqgt7tN_GC617e" data-action="violation_report" data-size="flexible"></div>
  <p id="violation-report-status" class="resident-listing-status" role="status" aria-live="polite"></p>
  <button type="submit" class="directory-primary-button">Submit Violation Report</button>
</form>

<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<script src="/assets/violation-report.js" defer></script>

## Relevant Documents

<div data-relevant-folder=""></div>
