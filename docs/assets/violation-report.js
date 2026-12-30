const form = document.getElementById("violation-report-form");
const status = document.getElementById("violation-report-status");

form?.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = form.querySelector('button[type="submit"]');
  const payload = Object.fromEntries(new FormData(form).entries());
  payload.turnstileToken = payload["cf-turnstile-response"] || "";
  status.className = "resident-listing-status";
  status.textContent = "Submitting your report...";
  submit.disabled = true;
  try {
    const response = await fetch("/api/community-violation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your report could not be submitted.");
    form.reset();
    status.className = "resident-listing-status resident-listing-status--success";
    status.textContent = "Thank you. Your community violation report has been submitted for review.";
  } catch (error) {
    status.className = "resident-listing-status resident-listing-status--error";
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
    globalThis.turnstile?.reset();
  }
});
