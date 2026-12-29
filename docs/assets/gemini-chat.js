// docs/assets/gemini-chat.js
(function () {
  let chatLoaded = false;
  const loadChat = () => {
    if (chatLoaded) return;
    chatLoaded = true;
    const script = document.createElement("script");
    script.type = "module";
    script.src = ["https:/", "cdn.jsdelivr.net", "npm", "deep-chat@2.1.1", "dist", "deepChat.bundle.js"].join("/");
    document.head.appendChild(script);
  };

  const toggleBtn = document.createElement("button");
  toggleBtn.id = "gemini-chat-toggle";
  toggleBtn.setAttribute("aria-label", "Ask HOA Assistant");
  toggleBtn.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z"/>
    </svg>
    <span>Ask HOA</span>
  `;

  const chatBox = document.createElement("div");
  chatBox.id = "gemini-chat-window";
  chatBox.classList.add("hidden");
  chatBox.innerHTML = `
    <div id="gemini-chat-header">
      <div class="gemini-title">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2L12 2Z"/>
        </svg>
        <span>HOA Assistant</span>
        <span class="gemini-badge">HOA Site Search</span>
      </div>
      <button id="gemini-chat-close" aria-label="Close chat">&times;</button>
    </div>
    <deep-chat
      id="zensical-deep-chat"
      connect='{"url": "/api/chat", "method": "POST"}'
      style="border: none; width: 100%; height: 420px; font-family: inherit;"
      textInput='{"placeholder": {"text": "Ask about our docs or shared files..."}}'
      introPanel='{
        "html": "<div style=\"text-align:center; padding: 16px; color: #555;\"><div style=\"font-weight:600; margin-bottom:4px;\">Ask anything about our docs & files</div><div style=\"font-size:12px; opacity:0.8;\">Searches public HOA pages and documents</div></div>"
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
