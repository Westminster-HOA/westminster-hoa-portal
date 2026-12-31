const SECURITY_HEADERS = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
};

export function notFoundResponse(request) {
  const wantsHtml = ["GET", "HEAD"].includes(request.method) &&
    /(?:text\/html|application\/xhtml\+xml)/i.test(request.headers.get("Accept") || "") ||
    ["GET", "HEAD"].includes(request.method) && !request.headers.get("Accept");

  return wantsHtml
    ? new Response(request.method === "HEAD" ? null : NOT_FOUND_HTML, {
      status: 404,
      headers: {
        ...SECURITY_HEADERS,
        "Content-Type": "text/html; charset=utf-8"
      }
    })
    : Response.json({ error: "Not Found" }, {
      status: 404,
      headers: SECURITY_HEADERS
    });
}

const NOT_FOUND_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>404 - Westminster HOA Terminal</title>
  <style>
    :root {
      color-scheme: dark;
      --green: #83ff8a;
      --green-bright: #c7ffca;
      --green-dim: #3f8f47;
      --screen: #020a03;
    }
    * { box-sizing: border-box; }
    body {
      min-height: 100vh;
      margin: 0;
      display: grid;
      place-items: center;
      padding: 0;
      background: #000;
      color: var(--green);
      font-family: "Courier New", Courier, monospace;
      text-shadow: 0 0 7px rgba(131, 255, 138, .45);
    }
    body::before {
      content: "";
      position: fixed;
      inset: 0;
      pointer-events: none;
      background: repeating-linear-gradient(
        to bottom,
        transparent 0,
        transparent 3px,
        rgba(111, 255, 120, .035) 4px
      );
    }
    .terminal {
      width: 100%;
      min-height: 100vh;
      overflow: hidden;
      background: #000;
    }
    .screen {
      width: min(900px, 100%);
      padding: clamp(38px, 8vw, 90px);
      font-size: clamp(.85rem, 2vw, 1.08rem);
      line-height: 1.7;
    }
    .line { min-height: 1.7em; margin: 0; white-space: nowrap; }
    .prompt { color: var(--green-bright); }
    .dim { color: var(--green-dim); }
    .error { color: #d7ffd9; }
    .question { margin-top: 32px; color: var(--green-bright); font-weight: 700; }
    .type {
      display: inline-block;
      width: 0;
      overflow: hidden;
      vertical-align: bottom;
      white-space: nowrap;
      animation: type var(--speed) steps(var(--chars), end) var(--delay) forwards;
    }
    .cursor {
      display: inline-block;
      width: .64em;
      height: 1.05em;
      margin-left: 3px;
      vertical-align: -.14em;
      background: var(--green-bright);
      box-shadow: 0 0 8px var(--green);
      animation: blink .85s steps(1, end) infinite;
    }
    .options {
      margin-top: 30px;
      opacity: 0;
      animation: reveal .2s linear 7.2s forwards;
    }
    .option {
      display: inline-block;
      color: var(--green);
      text-decoration: none;
      border-bottom: 1px solid transparent;
    }
    .option:hover, .option:focus-visible {
      color: var(--green-bright);
      border-color: currentColor;
      outline: 1px dashed currentColor;
      outline-offset: 5px;
    }
    @keyframes type { to { width: calc(var(--chars) * 1ch); } }
    @keyframes blink { 50% { opacity: 0; } }
    @keyframes reveal { to { opacity: 1; } }
    @media (max-width: 520px) {
      .screen { padding: 30px 20px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .type { width: auto; animation: none; }
      .options { opacity: 1; animation: none; }
      .cursor { animation: none; }
    }
  </style>
</head>
<body>
  <main class="terminal" aria-label="Westminster HOA system terminal showing a 404 page not found error">
    <div class="screen">
      <p class="line prompt"><span class="type" style="--chars: 27; --speed: 1s; --delay: .2s">GREETINGS PROFESSOR FALKEN.</span></p>
      <p class="line"><span class="type" style="--chars: 35; --speed: .9s; --delay: 1.5s">&gt; CONNECTING TO WESTMINSTER HOA...</span></p>
      <p class="line"><span class="type" style="--chars: 30; --speed: .8s; --delay: 2.6s">&gt; LOCATING REQUESTED PAGE...</span></p>
      <p class="line dim"><span class="type" style="--chars: 17; --speed: .45s; --delay: 3.6s">[ CONNECTION OK ]</span></p>
      <p class="line error"><span class="type" style="--chars: 25; --speed: .7s; --delay: 4.3s">ERROR 404: PAGE NOT FOUND.</span></p>
      <p class="line">&nbsp;</p>
      <p class="line question"><span class="type" style="--chars: 33; --speed: 1.5s; --delay: 5.3s">WOULD YOU LIKE TO PLAY A GAME?</span><span class="cursor" aria-hidden="true"></span></p>
      <div class="options">
        <p class="line">&gt; <a class="option" href="https://westminsterhoa.com/">RETURN TO WESTMINSTER HOA</a></p>
        <p class="line dim">&gt; [404] ESCAPE IS FUTILE.</p>
      </div>
    </div>
  </main>
</body>
</html>`;
