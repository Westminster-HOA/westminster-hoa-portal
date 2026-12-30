const form = document.getElementById("acc-request-form");
const status = document.getElementById("acc-request-status");
const startDate = form?.querySelector('[name="startDate"]');
const completionDate = form?.querySelector('[name="completionDate"]');

startDate?.addEventListener("change", () => {
  completionDate.min = startDate.value;
});

form?.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = form.querySelector('button[type="submit"]');
  const body = new FormData(form);
  for (const input of form.querySelectorAll('input[type="file"]')) {
    if (input.files.length > 5) {
      status.className = "resident-listing-status resident-listing-status--error";
      status.textContent = "Upload no more than five files in each category.";
      return;
    }
    if ([...input.files].some(file => file.size > 20 * 1024 * 1024)) {
      status.className = "resident-listing-status resident-listing-status--error";
      status.textContent = "Each attachment must be 20 MB or smaller.";
      return;
    }
  }
  body.set("turnstileToken", body.get("cf-turnstile-response") || "");
  status.className = "resident-listing-status";
  status.textContent = "Uploading and submitting your ACC request...";
  submit.disabled = true;
  try {
    const response = await fetch("/api/acc-request", {
      method: "POST",
      credentials: "same-origin",
      body
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Your request could not be submitted.");
    form.reset();
    completionDate.min = "";
    status.className = "resident-listing-status resident-listing-status--success";
    status.textContent = "Thank you. Your ACC request has been submitted for review.";
  } catch (error) {
    status.className = "resident-listing-status resident-listing-status--error";
    status.textContent = error.message;
  } finally {
    submit.disabled = false;
    globalThis.turnstile?.reset();
  }
});
