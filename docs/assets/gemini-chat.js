// docs/assets/gemini-chat.js
(function () {
  let chatLoaded = false;
  const loadChat = () => {
    if (chatLoaded) return;
    chatLoaded = true;
    const script = document.createElement("script");
    script.type = "module";
    script.src = "/assets/vendor/deepChat-2.5.1.bundle.js";
    document.head.appendChild(script);
  };

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "gemini-chat-toggle";
  toggleBtn.setAttribute("aria-label", "Ask HOA Assistant");
  toggleBtn.innerHTML = `
    <svg width="28" height="16" viewBox="0 0 48 24" fill="currentColor" aria-hidden="true">
      <path d="M35 20H7a7 7 0 0 1-.6-14A11 11 0 0 1 27 5a8 8 0 0 1 10 8h2a5 5 0 0 1 0 10H23v-3h12Z"/>
    </svg>
    <span>Ask HOA</span>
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
        <span>HOA Assistant</span>
        <span class="gemini-badge">Cloudflare</span>
      </div>
      <button id="gemini-chat-close" aria-label="Close chat">&times;</button>
    </div>
    <deep-chat
      id="zensical-deep-chat"
      connect='{"url": "/api/chat", "method": "POST"}'
      style="border: none; width: 100%; height: 420px; font-family: inherit;"
      textInput='{"placeholder": {"text": "Ask about our docs or shared files..."}, "styles": {"text": {"whiteSpace": "pre-wrap", "overflowWrap": "anywhere"}}}'
      introPanel='{
        "html": "<div style=\"text-align:center; padding: 16px; color: #555;\"><div style=\"font-weight:600; margin-bottom:4px;\">Ask anything about our public HOA records</div><div style=\"font-size:12px; opacity:0.8;\">Cloudflare</div></div>"
      }'
    ></deep-chat>
  `;

  document.body.appendChild(toggleBtn);
  document.body.appendChild(chatBox);

  toggleBtn.addEventListener("click", () => {
    loadChat();
    chatBox.classList.toggle("hidden");
  });
  document.getElementById("gemini-chat-close").addEventListener("click", () => {
    chatBox.classList.add("hidden");
  });
})();
