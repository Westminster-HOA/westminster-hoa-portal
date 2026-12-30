// docs/assets/gemini-chat.js
(function () {
  const toggleBtn = document.createElement("button");
  toggleBtn.id = "gemini-chat-toggle";
  toggleBtn.setAttribute("aria-label", "Ask WHOA");
  toggleBtn.innerHTML = `
    <svg width="28" height="16" viewBox="0 0 48 24" fill="currentColor" aria-hidden="true">
      <path d="M35 20H7a7 7 0 0 1-.6-14A11 11 0 0 1 27 5a8 8 0 0 1 10 8h2a5 5 0 0 1 0 10H23v-3h12Z"/>
    </svg>
    <span>Ask WHOA</span>
  `;

  const chatBox = document.createElement("div");
  chatBox.id = "gemini-chat-window";
  chatBox.classList.add("hidden");
  chatBox.innerHTML = `
    <div id="gemini-chat-header">
      <div class="gemini-title">
        <svg width="24" height="14" viewBox="0 0 48 24" fill="currentColor" aria-hidden="true">
          <path d="M35 20H7a7 7 0 0 1-.6-14A11 11 0 0 1 27 5a8 8 0 0 1 10 8h2a5 5 0 0 1 0 10H23v-3h12Z"/>
        </svg>
        <span>Ask WHOA</span>
      </div>
      <button id="gemini-chat-close" aria-label="Close chat">&times;</button>
    </div>
    <div class="gemini-chat-body">
      <div id="gemini-chat-messages" aria-live="polite">
        <div class="gemini-chat-intro">
          <strong>Ask anything about our public HOA records</strong>
          <small>Powered by Cloudflare</small>
        </div>
      </div>
      <form id="gemini-chat-form">
        <label class="gemini-visually-hidden" for="gemini-chat-input">Ask WHOA</label>
        <textarea id="gemini-chat-input" rows="1" maxlength="4000"
          placeholder="Ask about our docs or shared files..."></textarea>
        <button type="submit" aria-label="Send message">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="m2 21 21-9L2 3v7l15 2-15 2v7Z"/>
          </svg>
        </button>
      </form>
    </div>
  `;

  document.body.appendChild(toggleBtn);
  document.body.appendChild(chatBox);

  toggleBtn.addEventListener("click", () => {
    chatBox.classList.toggle("hidden");
    if (!chatBox.classList.contains("hidden")) {
      document.getElementById("gemini-chat-input").focus();
    }
  });
  document.getElementById("gemini-chat-close").addEventListener("click", () => {
    chatBox.classList.add("hidden");
  });

  const messages = [];
  const input = document.getElementById("gemini-chat-input");
  const messageList = document.getElementById("gemini-chat-messages");
  const form = document.getElementById("gemini-chat-form");
  const submit = form.querySelector("button");

  function addMessage(role, text) {
    const item = document.createElement("div");
    item.className = `gemini-message gemini-message-${role}`;
    item.textContent = text;
    messageList.appendChild(item);
    messageList.scrollTop = messageList.scrollHeight;
  }

  function resizeInput() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }

  function appendConversationMessage(role, text) {
    messages.push({ role, text });
    if (messages.length > 12) messages.splice(0, messages.length - 12);
  }

  input.addEventListener("input", resizeInput);
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text || submit.disabled) return;
    input.value = "";
    resizeInput();
    addMessage("user", text);
    appendConversationMessage("user", text);
    submit.disabled = true;
    const pending = document.createElement("div");
    pending.className = "gemini-message gemini-message-ai";
    pending.textContent = "Thinking...";
    messageList.appendChild(pending);
    messageList.scrollTop = messageList.scrollHeight;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages })
      });
      const payload = await response.json();
      if (!response.ok || !payload.text) {
        throw new Error(payload.error || "The assistant is temporarily unavailable.");
      }
      pending.remove();
      addMessage("ai", payload.text);
      appendConversationMessage("ai", payload.text);
    } catch (error) {
      pending.remove();
      addMessage("ai", error.message || "The assistant is temporarily unavailable.");
    } finally {
      submit.disabled = false;
      input.focus();
    }
  });
})();
