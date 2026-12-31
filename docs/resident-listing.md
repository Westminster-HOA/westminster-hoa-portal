---
title: Add or Update Resident Listing
hide:
  - toc
description: Add or update a participating household listing in the password-protected Westminster at Crabapple resident directory.
robots: noindex,nofollow
hide_relevant_documents: true
---

<div class="wm-page-eyebrow"><a href="/">Home</a> / <a href="/directory/">Resident Directory</a></div>

# Add or Update Resident Listing

Use this form to add or update your household in the Westminster directory and community communications. Enter the current information that should replace any previous listing.

<form id="resident-listing-form" class="resident-listing-form">
  <div class="resident-listing-grid">
    <fieldset>
      <legend>First homeowner</legend>
      <label>
        <span>First name <span aria-hidden="true">*</span></span>
        <input name="firstName" autocomplete="given-name" maxlength="120" required>
      </label>
      <label>
        <span>Last name <span aria-hidden="true">*</span></span>
        <input name="lastName" autocomplete="family-name" maxlength="120" required>
      </label>
      <label>
        <span>Phone <span aria-hidden="true">*</span></span>
        <input name="phone" type="tel" autocomplete="tel" inputmode="tel" maxlength="25" required>
      </label>
      <label>
        <span>Email <span aria-hidden="true">*</span></span>
        <input name="email" type="email" autocomplete="email" maxlength="320" required>
      </label>
    </fieldset>

    <fieldset>
      <legend>Second homeowner <small>optional</small></legend>
      <label>
        <span>First name</span>
        <input name="secondFirstName" maxlength="120">
      </label>
      <label>
        <span>Last name</span>
        <input name="secondLastName" maxlength="120">
      </label>
      <label>
        <span>Phone</span>
        <input name="secondPhone" type="tel" inputmode="tel" maxlength="25">
      </label>
      <label>
        <span>Email</span>
        <input name="secondEmail" type="email" maxlength="320">
      </label>
    </fieldset>
  </div>

  <fieldset class="resident-listing-address">
    <legend>Westminster address</legend>
    <div class="resident-listing-grid resident-listing-grid--address">
      <label>
        <span>Lot</span>
        <input name="lot" inputmode="numeric" pattern="[0-9]*" maxlength="12">
      </label>
      <label>
        <span>Street number</span>
        <input name="streetNumber" inputmode="numeric" autocomplete="address-line1" maxlength="20">
      </label>
      <label class="resident-listing-street">
        <span>Street name</span>
        <select name="streetName">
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

  <fieldset class="resident-listing-consents">
    <legend>Optional communications</legend>
    <label class="resident-listing-check">
      <input name="wifiConsent" type="checkbox">
      <span>
        <strong>Pool Wi-Fi access</strong>
        <small>I agree to the <a href="/legal/wireless-internet/">HOA wireless internet terms</a>.</small>
      </span>
    </label>
    <label class="resident-listing-check">
      <input name="smsConsent" type="checkbox">
      <span>
        <strong>SMS notifications</strong>
        <small>I agree to receive neighborhood text messages from Westminster HOA. <a href="/legal/privacy/">Privacy policy</a>.</small>
      </span>
    </label>
    <label class="resident-listing-check">
      <input name="emailConsent" type="checkbox">
      <span>
        <strong>Email communications</strong>
        <small>I agree to receive neighborhood email messages from Westminster HOA. <a href="/legal/privacy/">Privacy policy</a>.</small>
      </span>
    </label>
  </fieldset>

  <div class="cf-turnstile" data-sitekey="0x4AAAAAAHJqgt7tN_GC617e" data-action="resident_listing" data-size="flexible"></div>
  <p id="resident-listing-status" class="resident-listing-status" role="status" aria-live="polite"></p>
  <button type="submit" class="directory-primary-button">Submit Listing</button>
</form>

<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<script src="/assets/resident-listing.js" defer></script>
