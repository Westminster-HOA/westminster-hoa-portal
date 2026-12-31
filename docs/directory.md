---
title: Resident Directory
hide:
  - toc
description: Password-protected resident directory for participating Westminster at Crabapple households.
robots: noindex,nofollow
---

<div class="wm-page-eyebrow"><a href="/">Home</a> / Residents Only</div>

# Resident Directory

Contact information for Westminster HOA households, synced directly from the member database.

<div class="directory-panel">
<section id="dir-lock-card" class="directory-access-card directory-access-card--locked" aria-labelledby="dir-access-title">
  <div class="directory-access-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2Zm-7-2a2 2 0 0 1 4 0v2h-4V7Zm3 9.73V18h-2v-1.27a2 2 0 1 1 2 0Z"/></svg>
  </div>
  <div class="directory-access-copy">
    <div class="directory-security-kicker">Protected resident information</div>
    <h3 id="dir-access-title">Verify access to continue</h3>
    <form id="dir-login-form" class="directory-login-form">
      <label class="directory-password-field">
        <span class="visually-hidden">Community directory password</span>
        <input type="password" id="dir-password" autocomplete="current-password" placeholder="Directory password" required>
      </label>
      <button type="submit" id="dir-submit-btn" class="directory-primary-button">Unlock Directory</button>
    </form>
    <div id="dir-error" class="directory-error hidden" role="alert"></div>
  </div>
</section>

<section id="dir-unlocked-card" class="directory-access-card directory-access-card--unlocked hidden" aria-live="polite">
  <div class="directory-access-icon" aria-hidden="true">
    <svg viewBox="0 0 24 24"><path d="M17 9H8V7a4 4 0 0 1 7.83-1.16l1.92-.56A6 6 0 0 0 6 7v2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2Zm-4 7.73V18h-2v-1.27a2 2 0 1 1 2 0Z"/></svg>
  </div>
  <div class="directory-access-copy">
    <div class="directory-security-kicker directory-security-kicker--active">Authenticated session</div>
    <h3>Resident directory access granted</h3>
    <p><span id="dir-count">0 households</span> &middot; Connected to the member database</p>
  </div>
  <button type="button" id="dir-lock-btn" class="directory-lock-button">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2Zm-7-2a2 2 0 0 1 4 0v2h-4V7Zm3 9.73V18h-2v-1.27a2 2 0 1 1 2 0Z"/></svg>
    Lock Directory
  </button>
</section>

<div id="dir-roster-placeholder" class="directory-roster-placeholder">
  Unlock the directory to view and search the household directory.
</div>

<div id="dir-roster-box" class="directory-roster hidden">
  <label class="directory-search">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m20.71 19.29-4.16-4.16A7.5 7.5 0 1 0 15.13 16.55l4.16 4.16 1.42-1.42ZM5 10.5a5.5 5.5 0 1 1 11 0 5.5 5.5 0 0 1-11 0Z"/></svg>
    <span class="visually-hidden">Filter directory</span>
    <input type="search" id="dir-search-input" placeholder="Filter by name, street, lot, or email...">
  </label>
  <div class="directory-table-scroll">
    <table class="directory-table">
      <thead>
        <tr>
          <th scope="col">Household / Resident</th>
          <th scope="col">Street Address</th>
          <th scope="col">Lot / Unit</th>
          <th scope="col">Contact</th>
        </tr>
      </thead>
      <tbody id="dir-tbody"></tbody>
    </table>
  </div>
</div>
</div>

## Add or Update Resident Listing

Need to add your household or update contact information? Use the resident listing form; approved changes appear in the directory.

<a class="directory-primary-button" href="/resident-listing/">Add or Update Resident Listing</a>

<script>
(function () {
  const lockCard = document.getElementById("dir-lock-card");
  const unlockedCard = document.getElementById("dir-unlocked-card");
  const rosterPlaceholder = document.getElementById("dir-roster-placeholder");
  const rosterBox = document.getElementById("dir-roster-box");
  const form = document.getElementById("dir-login-form");
  const passInput = document.getElementById("dir-password");
  const submitBtn = document.getElementById("dir-submit-btn");
  const errorBox = document.getElementById("dir-error");
  const searchInput = document.getElementById("dir-search-input");
  const tbody = document.getElementById("dir-tbody");
  const countLabel = document.getElementById("dir-count");

  let allResidents = [];

  const escapeHtml = value => String(value || "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);

  function renderRows(list) {
    countLabel.textContent = `${list.length} of ${allResidents.length} households`;
    tbody.innerHTML = list.length
      ? list.map(resident => `
          <tr>
            <td>
              <strong>${escapeHtml(resident.name)}</strong>
              <span class="directory-subtext">Homeowner</span>
            </td>
            <td>${escapeHtml(resident.address)}</td>
            <td class="directory-lot">${escapeHtml(resident.lot)}</td>
            <td>
              ${resident.email ? `<a href="mailto:${escapeHtml(resident.email)}">${escapeHtml(resident.email)}</a>` : ""}
              ${resident.phone ? `<span class="directory-subtext"><a href="tel:${escapeHtml(resident.phone)}">${escapeHtml(resident.phone)}</a></span>` : ""}
              ${resident.email2 ? `<a class="directory-secondary-contact" href="mailto:${escapeHtml(resident.email2)}">${escapeHtml(resident.email2)}</a>` : ""}
              ${resident.phone2 ? `<span class="directory-subtext"><a href="tel:${escapeHtml(resident.phone2)}">${escapeHtml(resident.phone2)}</a></span>` : ""}
            </td>
          </tr>`).join("")
      : `<tr><td colspan="4" class="directory-empty">No matching residents found.</td></tr>`;
  }

  function showUnlocked() {
    lockCard.classList.add("hidden");
    unlockedCard.classList.remove("hidden");
    rosterPlaceholder.classList.add("hidden");
    rosterBox.classList.remove("hidden");
    searchInput.value = "";
    renderRows(allResidents);
  }

  async function unlockDirectory(password, resume = false) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Verifying...";
    errorBox.classList.add("hidden");
    try {
      const response = await fetch("/api/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, resume }),
        credentials: "same-origin"
      });
      const data = await response.json();
      if (!response.ok) {
        if (!resume) {
          errorBox.textContent = data.error || "Incorrect password.";
          errorBox.classList.remove("hidden");
        }
        return;
      }
      passInput.value = "";
      allResidents = (data.residents || []).sort((a, b) => a.name.localeCompare(b.name));
      showUnlocked();
    } catch {
      errorBox.textContent = "The directory could not be loaded. Please try again.";
      errorBox.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Unlock Directory";
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    unlockDirectory(passInput.value);
  });

  searchInput.addEventListener("input", () => {
    const query = searchInput.value.toLowerCase().trim();
    renderRows(allResidents.filter(resident =>
      `${resident.name} ${resident.address} ${resident.lot} ${resident.email} ${resident.email2} ${resident.phone} ${resident.phone2}`.toLowerCase().includes(query)
    ));
  });

  document.getElementById("dir-lock-btn").addEventListener("click", () => {
    fetch("/api/directory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ lock: true })
    });

    allResidents = [];
    passInput.value = "";
    unlockedCard.classList.add("hidden");
    rosterBox.classList.add("hidden");
    lockCard.classList.remove("hidden");
    rosterPlaceholder.classList.remove("hidden");
  });

  unlockDirectory("", true);
})();
</script>
## Relevant Documents

<div data-relevant-folder=""></div>
