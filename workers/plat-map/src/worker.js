import { notFoundResponse } from "../../../src/not-found.js";

// worker.js
var HTML = `<!DOCTYPE html>
<html>
<head>
  <link rel="icon" type="image/png" sizes="64x64" href="https://westminsterhoa.com/assets/images/westminster-favicon-black.png" />
  <meta charset="utf-8" />
  <title>Westminster at Crabapple \u2014 Interactive Plat Map</title>
  <meta name="viewport" content="initial-scale=1,maximum-scale=1,user-scalable=no" />
  <link
    href="https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl.css"
    rel="stylesheet"
    integrity="sha384-GTsgKcJXGSkBp0M68qpxkz9XovzVH0PwSrjYONvkn3tXtySOSq+a14bG2gVJHwQG"
    crossorigin="anonymous"
  />
  <script
    src="https://api.mapbox.com/mapbox-gl-js/v3.9.4/mapbox-gl.js"
    integrity="sha384-6n2K1DrzgWGGSk27MMcdlTM9vJMWP+SZztsVIlnZ2UIApwUc+mJq8Ql2Z9g+QopV"
    crossorigin="anonymous"
  ><\/script>
  <style>
    @font-face {
      font-family: "IBM Plex Sans";
      font-style: normal;
      font-weight: 400;
      font-display: swap;
      src: url("https://westminsterhoa.com/images/fonts/ibm-plex-sans-400-normal.woff2?plat-v2") format("woff2");
    }
    @font-face {
      font-family: "IBM Plex Sans";
      font-style: normal;
      font-weight: 600;
      font-display: swap;
      src: url("https://westminsterhoa.com/images/fonts/ibm-plex-sans-500-normal.woff2?plat-v2") format("woff2");
    }
    :root {
      --wm-ui-font: "IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --wm-ui-primary: #202124;
      --wm-ui-primary-strong: #111111;
      --wm-ui-text: rgba(0, 0, 0, 0.87);
      --wm-ui-muted: rgba(0, 0, 0, 0.6);
      --wm-ui-border: #d8e0e8;
      --wm-ui-surface: #f5f5f5;
    }
    body { margin: 0; padding: 0; overflow: hidden; font-family: var(--wm-ui-font); }
    #map { position: absolute; top: 0; bottom: 0; width: 100%; }
    .map-overlay {
      position: absolute;
      top: 12px;
      left: 12px;
      background: #ffffff;
      padding: 14px 16px;
      border: 1px solid var(--wm-ui-border);
      border-radius: 14px;
      font-family: var(--wm-ui-font);
      font-size: 15px;
      color: var(--wm-ui-text);
      box-shadow: 0 8px 24px rgba(23, 40, 58, 0.06);
      z-index: 1;
      width: 220px;
      max-width: calc(100vw - 65px);
    }
    .control-group { margin-bottom: 10px; }
    .control-group:last-child { margin-bottom: 0; }
    .slider-label { display: block; font-weight: 600; margin-bottom: 7px; color: var(--wm-ui-text); font-size: 15px; }
    input[type="range"] { width: 100%; cursor: pointer; accent-color: var(--wm-ui-primary); }
    .layer-list { border-top: 1px solid var(--wm-ui-border); padding-top: 10px; }
    .layer-item {
      display: flex;
      align-items: center;
      margin-bottom: 6px;
      cursor: pointer;
      user-select: none;
      color: var(--wm-ui-text);
      font-size: 15px;
    }
    .layer-item:last-child { margin-bottom: 0; }
    .layer-item input { margin-right: 8px; cursor: pointer; accent-color: var(--wm-ui-primary); }
    .new-window-bar {
      border-top: 1px solid var(--wm-ui-border);
      padding-top: 10px;
      margin-top: 10px;
      text-align: right;
    }
    .new-window-link {
      color: var(--wm-ui-muted);
      text-decoration: none;
      font-weight: 500;
      font-size: 13px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px;
      border-radius: 5px;
    }
    .new-window-link:hover {
      background: rgba(0, 0, 0, 0.06);
      color: var(--wm-ui-primary-strong);
      text-decoration: none;
    }
    .mapboxgl-ctrl-group {
      overflow: hidden;
      border: 1px solid var(--wm-ui-border) !important;
      border-radius: 6px !important;
      background: #ffffff !important;
      box-shadow: 0 6px 20px rgba(23, 40, 58, 0.06) !important;
      font-family: var(--wm-ui-font) !important;
    }
    .mapboxgl-ctrl-group button { color: var(--wm-ui-text) !important; }
    .mapboxgl-ctrl-group button + button {
      border-top-color: var(--wm-ui-border) !important;
    }
    .mapboxgl-ctrl button:focus-visible,
    input:focus-visible,
    a:focus-visible {
      outline: 3px solid var(--wm-ui-primary);
      outline-offset: 2px;
    }
  </style>
</head>
<body>

<div id="map"></div>
<div class="map-overlay">
  <div class="control-group">
    <label class="slider-label" for="slider">Plat Opacity: <span id="slider-value">60%</span></label>
    <input id="slider" type="range" min="0" max="100" step="1" value="60" />
  </div>
  <div class="control-group layer-list" id="layer-toggles"></div>
  <div class="new-window-bar">
    <a id="new-window-link" class="new-window-link" href="#" target="_blank" rel="noopener noreferrer">
      Open Full Map &#8599;
    </a>
  </div>
</div>

<script>
  mapboxgl.accessToken = '__MAPBOX_PUBLIC_TOKEN__';

  document.getElementById('new-window-link').href = window.location.href;

  const isEmbedded = window.self !== window.top;

  const platLayers = [
    { id: 'Final Plat Phase 1A', label: 'Final Plat Phase 1A' },
    { id: 'Final Plat Phase 1B', label: 'Final Plat Phase 1B' },
    { id: 'Final Plat Phase 2', label: 'Final Plat Phase 2' },
    { id: 'Storm Drainage Plan Phase 1', label: 'Storm Drainage Plan Phase 1' },
    { id: 'Storm Drainage Plan Phase 2', label: 'Storm Drainage Plan Phase 2' }
  ];

  const map = new mapboxgl.Map({
    container: 'map',
    style: 'mapbox://styles/jglelacheur/cjti8uds8m1tv77cvjxh91lsx',
    pitchWithRotate: false,
    maxPitch: 0,
    cooperativeGestures: isEmbedded
  });

  map.addControl(new mapboxgl.NavigationControl(), 'top-right');

  const slider = document.getElementById('slider');
  const sliderValue = document.getElementById('slider-value');
  const togglesContainer = document.getElementById('layer-toggles');

  map.on('load', () => {
    platLayers.forEach((layer, index) => {
      if (map.getLayer(layer.id)) {
        map.setLayoutProperty(layer.id, 'visibility', index === 0 ? 'visible' : 'none');
        map.setPaintProperty(layer.id, 'raster-opacity', 0.6);
      }
    });
  });

  platLayers.forEach((layer, index) => {
    const label = document.createElement('label');
    label.className = 'layer-item';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'plat-layer';
    radio.value = layer.id;
    radio.checked = (index === 0);

    radio.addEventListener('change', (e) => {
      if (e.target.checked) {
        platLayers.forEach((l) => {
          if (map.getLayer(l.id)) {
            map.setLayoutProperty(
              l.id,
              'visibility',
              l.id === layer.id ? 'visible' : 'none'
            );
          }
        });
      }
    });

    label.appendChild(radio);
    label.appendChild(document.createTextNode(layer.label));
    togglesContainer.appendChild(label);
  });

  slider.addEventListener('input', (e) => {
    const opacity = parseInt(e.target.value, 10);
    platLayers.forEach((layer) => {
      if (map.getLayer(layer.id)) {
        map.setPaintProperty(layer.id, 'raster-opacity', opacity / 100);
      }
    });
    sliderValue.textContent = opacity + '%';
  });
<\/script>

</body>
</html>`;
var worker_default = {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/health" || path === "/ready") {
      const configured = Boolean(env.MAPBOX_PUBLIC_TOKEN);
      return Response.json({
        service: "plat-map",
        environment: env.ENVIRONMENT || "production",
        version: env.RELEASE_VERSION || "unknown",
        status: path === "/ready" && !configured ? "not-ready" : (path === "/ready" ? "ready" : "ok"),
        checks: path === "/ready" ? { mapboxToken: configured } : undefined
      }, {
        status: path === "/ready" && !configured ? 503 : 200,
        headers: { "Cache-Control": "no-store" }
      });
    }
    if (path !== "/") return notFoundResponse(request);
    if (!env.MAPBOX_PUBLIC_TOKEN) {
      return new Response("The interactive map is temporarily unavailable.", { status: 503 });
    }
    return new Response(HTML.replace("__MAPBOX_PUBLIC_TOKEN__", env.MAPBOX_PUBLIC_TOKEN), {
      headers: {
        "Content-Type": "text/html;charset=UTF-8",
        "Cache-Control": "public, max-age=60"
      }
    });
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
