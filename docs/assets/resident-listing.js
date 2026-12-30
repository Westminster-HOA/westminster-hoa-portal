const form = document.getElementById("resident-listing-form");
const status = document.getElementById("resident-listing-status");

form?.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = form.querySelector('button[type="submit"]');
  const formData = new FormData(form);
  const payload = Object.fromEntries(formData.entries());
  payload.wifiConsent = formData.has("wifiConsent");
  payload.smsConsent = formData.has("smsConsent");
  payload.emailConsent = formData.has("emailConsent");
  payload.turnstileToken = formData.get("cf-turnstile-response");
  status.className = "resident-listing-status";
  status.textContent = "Submitting your listing...";
  submit.disabled = true;
  try {
    const response = await fetch("/api/resident-listing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your listing could not be submitted.");
    form.reset();
    status.className = "resident-listing-status resident-listing-status--success";
    status.textContent = "Thank you. Your listing has been submitted for review.";
  } catch (error) {
    status.className = "resident-listing-status resident-listing-status--error";
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
    globalThis.turnstile?.reset();
  }
});
