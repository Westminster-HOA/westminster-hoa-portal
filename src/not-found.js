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
  <title>404 — Lost on the Trail</title>
  <style>
    :root {
      color-scheme: dark;
      --ink: #fff5cf;
      --muted: #d4c59b;
      --night: #101912;
      --panel: #17251a;
      --border: #8aa66c;
      --accent: #f2b84b;
      --earth: #6f482c;
      --grass: #334d2f;
    }
    * { box-sizing: border-box; }
    body {
      min-height: 100vh;
      margin: 0;
      display: grid;
      place-items: center;
      padding: 28px;
      background:
        linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px),
        var(--night);
      background-size: 8px 8px;
      color: var(--ink);
      font-family: "Courier New", Courier, monospace;
    }
    main {
      width: min(760px, 100%);
      border: 5px solid var(--border);
      outline: 2px solid #4b643d;
      outline-offset: -10px;
      background: var(--panel);
      box-shadow: 16px 16px 0 #080d09;
    }
    .scene {
      overflow: auto;
      padding: clamp(18px, 5vw, 42px);
      background: #203821;
    }
    .ascii {
      margin: 0;
      color: #f6e8b3;
      font: 700 clamp(.48rem, 1.25vw, .9rem)/1.18 "Courier New", Courier, monospace;
      white-space: pre;
      text-align: center;
      text-shadow: 2px 2px 0 #0c1710;
    }
    .accent { color: var(--accent); }
    .muted { color: var(--muted); }
    .trail-link {
      color: var(--accent);
      text-decoration: none;
    }
    .trail-link:hover, .trail-link:focus-visible {
      color: #fff8d8;
      text-decoration: underline;
      outline: 2px dashed #fff8d8;
      outline-offset: 3px;
    }
    @media (max-width: 520px) {
      body { padding: 12px; }
      .scene { padding: 14px 10px; }
      main { box-shadow: 8px 8px 0 #080d09; }
    }
    @media (prefers-reduced-motion: no-preference) {
      .wagon-ascii { animation: rumble .7s steps(2, end) infinite alternate; }
      @keyframes rumble { to { transform: translate(2px, -1px); } }
    }
  </style>
</head>
<body>
  <main>
    <div class="scene">
      <pre class="ascii" aria-label="404. The traveler has fallen to dysentery. Original ASCII wagon on a lost trail. Return to the Westminster HOA home page.">
<span class="accent">     _  _     ___      _  _
    | || |   / _ \    | || |
    | || |_ | | | |   | || |_
    |__   _|| |_| |   |__   _|
       |_|   \___/       |_|

           -  LOST ON THE TRAIL  -</span>

         .       *                    .
                  *             \|/        .
                       ________   |              __
           /\         /        \ / \          _/  \_
          /  \   /\  /  /\      V   \   /\  /        \
         /____\ /  \/  /  \   .       \/  \/    .       \
      ____________________________________________________

<span class="wagon-ascii">                    ________
              _____/        \_____
             /                    \\
            /____.----.____.----.__\
            |   /  __  \/  __  \   |____
            |  (  /  \ || /  \  )  |    \__
            |___\  O  /||\  O  /____|       \
                 \____/  \____/    /=========
                  \             __/    \\   //
                   '-----------'       \\_//</span>

                  ~ ~ ~ LOST TRAIL ~ ~ ~
      ____________________________________________________

       THE TRAVELER HAS FALLEN TO DYSENTERY.

<span class="muted"> This page wandered off the trail without enough clean water.
 The rest of the Westminster HOA site is still in good health.</span>

              +-------------------------+
              | <a class="trail-link" href="https://westminsterhoa.com/">RETURN TO CIVILIZATION</a> |
              +-------------------------+

<span class="muted">    ORIGINAL ASCII ARTWORK + COPY MADE FOR WESTMINSTER HOA</span>
</pre>
    </div>
  </main>
</body>
</html>`;
