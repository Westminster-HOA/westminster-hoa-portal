---
title: Resident Directory
---

<style>
  .dir-eyebrow {
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--md-primary-fg-color, #4051b5);
    margin-bottom: 0.35rem;
  }
  .dir-card {
    border: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
    border-radius: 8px;
    padding: 1.25rem;
    margin: 1rem 0 1.5rem 0;
    background: var(--md-default-bg-color, #fff);
  }
  .dir-form-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 0.75rem;
  }
  .dir-input {
    flex: 1;
    min-width: 210px;
    padding: 9px 12px;
    border: 1px solid var(--md-default-fg-color--lightest, #cbd5e1);
    border-radius: 6px;
    background: var(--md-code-bg-color, rgba(0, 0, 0, 0.03));
    color: var(--md-default-fg-color, inherit);
    font-size: 0.85rem;
  }
  .dir-btn {
    padding: 9px 18px;
    border: none;
    border-radius: 6px;
    background: var(--md-primary-fg-color, #4051b5);
    color: var(--md-primary-bg-color, #fff);
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;
  }
  .dir-btn:hover { filter: brightness(1.08); }
  .dir-btn-outline {
    padding: 6px 12px;
    border-radius: 6px;
    border: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.2));
    background: transparent;
    color: var(--md-default-fg-color, inherit);
    font-size: 0.78rem;
    font-weight: 600;
    cursor: pointer;
  }
  .dir-status-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 0.85rem;
  }
  .dir-table-card {
    border: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
    border-radius: 8px;
    overflow: hidden;
    margin: 1rem 0;
  }
  .dir-table-header {
    padding: 10px 12px;
    background: var(--md-code-bg-color, rgba(0, 0, 0, 0.04));
    border-bottom: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
  }
  .dir-search {
    flex: 1;
    min-width: 200px;
    padding: 7px 10px;
    border: 1px solid var(--md-default-fg-color--lightest, #cbd5e1);
    border-radius: 6px;
    background: var(--md-default-bg-color, #fff);
    color: var(--md-default-fg-color, inherit);
    font-size: 0.82rem;
  }
  .dir-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.8rem;
  }
  .dir-table th {
    text-align: left;
    padding: 8px 10px;
    background: var(--md-code-bg-color, rgba(0, 0, 0, 0.02));
    border-bottom: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.12));
    font-weight: 600;
    white-space: nowrap;
  }
  .dir-table td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--md-default-fg-color--lightest, rgba(0, 0, 0, 0.08));
    vertical-align: top;
  }
  .dir-table tr:last-child td { border-bottom: none; }
  .dir-lot { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .dir-sub { font-size: 0.74rem; opacity: 0.7; }
  .dir-err { color: #dc2626; font-size: 0.8rem; margin-top: 8px; }
  .hidden { display: none !important; }
</style>

<div class="dir-eyebrow">Westminster at Crabapple • Residents Only</div>

# Resident Directory

Contact information for Westminster HOA households, synced directly from our community roster.

## Directory Access

<div id="dir-lock-card" class="dir-card">
  <strong>🔒 Password Required</strong>
  <div class="dir-sub" style="margin-top:4px;">Enter the community directory password provided by the HOA Board to unlock neighbor contact details.</div>
  <form id="dir-login-form" class="dir-form-row">
    <input type="password" id="dir-password" class="dir-input" placeholder="Enter directory password" required />
    <button type="submit" id="dir-submit-btn" class="dir-btn">Unlock Directory</button>
  </form>
  <div id="dir-error" class="dir-err hidden"></div>
</div>

<div id="dir-unlocked-card" class="dir-card hidden">
  <div class="dir-status-bar">
    <span>🔓 <strong>Directory Unlocked</strong> · <span id="dir-count">0 households</span></span>
    <button type="button" id="dir-lock-btn" class="dir-btn-outline">Lock Directory</button>
  </div>
</div>

## Household Roster

<div id="dir-roster-placeholder" class="dir-card" style="text-align:center;opacity:0.7;font-size:0.85rem;">
  Unlock the directory above to view and search the household roster.
</div>

<div id="dir-roster-box" class="dir-table-card hidden">
  <div class="dir-table-header">
    <input type="search" id="dir-search-input" class="dir-search" placeholder="Filter by name, street, lot, or email..." />
  </div>
  <div style="overflow-x:auto;">
    <table class="dir-table">
      <thead>
        <tr>
          <th>Household / Resident</th>
          <th>Street Address</th>
          <th>Lot / Unit</th>
          <th>Contact</th>
        </tr>
      </thead>
      <tbody id="dir-tbody"></tbody>
    </table>
  </div>
</div>

## Updating Your Listing

Need to update your email address, phone number, or household listing? Submit a request through the **Submit a Request** page or contact the HOA Board, and your directory entry will update automatically.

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

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m]));
  }

  function renderRows(list) {
    countLabel.textContent = `${list.length} of ${allResidents.length} households`;
    tbody.innerHTML = list.length
      ? list.map(r => `
          <tr>
            <td>
              <strong>${esc(r.name)}</strong>
              ${r.type ? `<div class="dir-sub">${esc(r.type)}</div>` : ""}
            </td>
            <td>${esc(r.address)}</td>
            <td class="dir-lot">${esc(r.lot)}</td>
            <td>
              ${r.email ? `<div><a href="mailto:${esc(r.email)}">${esc(r.email)}</a></div>` : ""}
              ${r.phone ? `<div class="dir-sub"><a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></div>` : ""}
            </td>
          </tr>`).join("")
      : `<tr><td colspan="4" style="text-align:center;opacity:0.65;padding:18px;">No matching residents found.</td></tr>`;
  }

  async function unlockDirectory(password) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Verifying...";
    errorBox.classList.add("hidden");
    try {
      const res = await fetch("/api/directory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (!res.ok) {
        sessionStorage.removeItem("hoa_dir_pw");
        errorBox.textContent = data.error || "Incorrect password.";
        errorBox.classList.remove("hidden");
        return;
      }
      sessionStorage.setItem("hoa_dir_pw", password);
      allResidents = (data.residents || []).sort((a, b) => a.name.localeCompare(b.name));
      renderRows(allResidents);
      lockCard.classList.add("hidden");
      unlockedCard.classList.remove("hidden");
      rosterPlaceholder.classList.add("hidden");
      rosterBox.classList.remove("hidden");
    } catch (e) {
      errorBox.textContent = "Network error. Please try again.";
      errorBox.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Unlock Directory";
    }
  }

  form.addEventListener("submit", e => {
    e.preventDefault();
    unlockDirectory(passInput.value);
  });

  searchInput.addEventListener("input", () => {
    const q = searchInput.value.toLowerCase().trim();
    const filtered = allResidents.filter(r =>
      `${r.name} ${r.address} ${r.lot} ${r.email} ${r.phone}`.toLowerCase().includes(q)
    );
    renderRows(filtered);
  });

  document.getElementById("dir-lock-btn").addEventListener("click", () => {
    sessionStorage.removeItem("hoa_dir_pw");
    allResidents = [];
    passInput.value = "";
    unlockedCard.classList.add("hidden");
    rosterBox.classList.add("hidden");
    lockCard.classList.remove("hidden");
    rosterPlaceholder.classList.remove("hidden");
  });

  const saved = sessionStorage.getItem("hoa_dir_pw");
  if (saved) unlockDirectory(saved);
})();
</script>
