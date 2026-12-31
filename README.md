# westminster-hoa-portal

Westminster at Crabapple HOA website, built with Zensical.

## Header logo

Use WebP for site image assets. The homepage header uses
`Westminster-Logo-White.webp`; other pages use `Westminster-Logo-Black.webp`.
Both are 384px lossless WebP exports from the original high-resolution artwork,
with excess transparent padding trimmed and transparency preserved.
Keep these high-density exports rather than enlarging the old 250px black logo.
The header logo renders at 69.12px high, or 57.6px on screens up to 768px wide,
with its original aspect ratio and centered vertical breathing room. The header
row is 96px high on desktop and 84px on compact screens.

The favicon is derived from the black logo, with its padding trimmed and the
mark centered on a transparent square canvas. Every portal page uses one
root-absolute, versioned PNG URL so browsers cannot select competing favicon
declarations or associate separate records with page paths. The mark is
contrast-adjusted at its native favicon size so its fine lines remain visible.
A root
`favicon.ico` provides matching 16px, 32px, 48px, and 64px fallback sizes for
browsers that request the conventional icon URL. Other site images remain
WebP.

The header uses an 80px row (72px on phones) with the logo, desktop navigation links,
search, and the homepage weather widget. From 76em (1,216px at the default browser
font size), the homepage search button shows its magnifying glass inside a
36px-high visible box without text. Smaller screens and interior pages keep the compact
icon-only button. Both open the same search dialog.
It keeps 16px of padding at both edges. Below 360px, the homepage uses two rows:
logo and weather above, menu and search below, retaining all four controls.
The icon-only search control is centered without a filled button background;
both search styles retain a visible keyboard-focus outline.
Top navigation appears from 60em (960px at the default browser font size).
Below that width, every page uses the hamburger drawer; widening the window
closes an open drawer. Interior pages use three columns from 960px: a 220px
navigation rail, flexible content column, and 200px table of contents, separated
by 30px gutters. The centered layout has a 1,240px maximum width and 24px outer
margins (20px on phones). Sidebar positioning is explicitly reset at this same
breakpoint so the native drawer and floating table of contents cannot overlap
the desktop article. The homepage and Data Room keep their separate layouts.
Sidebar groups use Zensical's native collapsible navigation. The current page's
ancestor groups start expanded so its highlighted link is visible; unrelated
groups start collapsed. Header navigation and sidebar links share the navigation
tree in `zensical.toml`. User toggles are not reset when the drawer opens.
The left-sidebar scrollbar retains the theme's default gray thumb, including
hover and keyboard-focus states, instead of adopting the dark accent color.
Interior pages use the shared Worker-app UI tokens: IBM Plex Sans, navy primary
actions, slate text, light borders, 6px controls, 10px content surfaces, and the
same focus-ring and table treatment as the Data Room file explorer.
The menu starts with Home; the theme's duplicate site-name heading is hidden.
Do not force nested navigation lists visible or check every navigation toggle.
Shared page layouts, sidebar breakpoints, section labels (`wm-page-eyebrow`),
header, and footer styling live in `docs/assets/westminster-theme.css`, not
duplicated inline styles. The template sets the page class in the head before
content renders. Interior article typography uses a compact, rem-based scale:
12px breadcrumbs, 28px page titles, 22px section headings, and 18px subheadings
at the default root size. Breadcrumbs retain their normal capitalization
(for example, "Home / Governance"), without all-caps styling or extra letter spacing.
Below 600px, titles become 24px and section headings
20px. Headings use medium weight and tighter spacing; body text, navigation,
the homepage, and the Data Room are unchanged. The Data Room keeps its wider
layout. On compact screens, the floating table-of-contents
control sits above the AI button rather than underneath it.
Copyright and Legal links wrap together on the left; a Made with Zensical credit
appears on the right, with space for floating controls on smaller screens.
The homepage header remains transparent as the page scrolls, with the hero
extending behind it. Section labels link to Home before the section name and
use regular-weight dark text.
Links, navigation indicators, and document-explorer
icons use dark foregrounds; existing background shading remains unchanged.

## Landing layout

The homepage body is a single full-height photo landing area. Its four
quick-access cards sit inside the image at the bottom, followed directly by the
footer. There is no visible landing-page heading, leaving the entrance monuments
and street unobstructed. The hero aligns its cards to the bottom.
Cards use four columns on desktop, two on tablets, and one on phones;
the landing area can grow vertically on small screens to avoid clipping.
Cards show Community, ACC, Directory, and Data Room, each with a short description
and a decorative icon to the left of its title. Titles use 18px type above 16px
descriptions at the default root size, both with 1.4 line height.
Noun Project icons are converted
losslessly to WebP. Their creator credits, source
links, and CC BY 3.0 license are listed in the Legal page's Icon Credits section.
Previous/next-page navigation stays white with dark links, matching the body on
every document page. The thin black footer below it contains the copyright, a
Legal link, and the Zensical credit; content can wrap on narrow screens.
The Legal page links to the privacy/cookie policy and terms.

## Fonts and icons

The fonts referenced by `docs/stylesheets/fonts.css` are bundled in
`docs/images/fonts/`: IBM Plex Sans (300, 400, 500, 700) and IBM Plex Mono
(400, 700), including italics. These Latin WOFF2 files are from the
[Fontsource distribution](https://fontsource.org/), with IBM's SIL Open Font
License included as `OFL.txt`. The landing headline uses Abril Fatface, also
self-hosted from Fontsource and licensed under OFL in `OFL-Abril-Fatface.txt`.
Keep all referenced files when updating fonts;
the site makes no runtime requests to an external font provider.

The HTML preloads IBM Plex Sans 400 on every page and 500/700 on the homepage,
where navigation and card labels use those weights. This lets the browser
discover the visible fonts without waiting for CSS. Keep `crossorigin` on
font preloads so the font requests reuse them. Native search still loads its
index through Zensical; do not add a fetch preload for `search.json`, because
the theme's blob request cannot reuse it.

The four card icons use Juicy Fish's outline designs: location pin, pencil,
two people, and folder. Preserve the corresponding Legal-page credits when
replacing their WebP assets.

## Homepage weather

The homepage embeds the existing `westminster-hoa-weather` Cloudflare Worker at
`https://weather.westminsterhoa.com/`. That hostname is configured as a Worker
Custom Domain, not a portal route. Weather Worker updates do not require a
portal rebuild; the iframe loads independently in the browser.
The widget uses a centered 20%-reduced scale with an 82.944px frame height
(73.728px on phones). Temperature and
conditions both use 12px type (11px on phones) with regular (400) weight.
Conditions wrap within the available space rather than running off the edge.
These internal styles live in the separate Worker's source; the portal
stylesheet controls the iframe size. For CSS-only Worker updates, inherit
bindings from the currently deployed version, not the latest uploaded version,
which may be an undeployed or rolled-back revision.

## Governing Documents and Plat Maps

Governance groups its governing-document overview, Articles of Incorporation,
Bylaws, CC&Rs, and Plat Maps under Governing Documents. Each page's Relevant
Documents widget points to its corresponding Data Room folder.
Plat Maps retains the `/governance/plat-map-viewer/` URL and embeds the existing `westminster-plat-map` Worker at
`https://plats.westminsterhoa.com/`, its Worker Custom Domain. The map fills the
content column beside the normal left navigation, above a Relevant Documents
widget scoped to `Real Estate & Property/Site Plans and Surveys/Final Plats and
Boundaries`. Its `hide: [toc]` front matter removes the
right sidebar; the template's `has-no-toc` class also removes that grid track.
Other interior pages retain their three-column layout. On small screens, the
map stays within the content width and navigation uses the normal drawer.
A separate link opens the full map even if the embed is unavailable.
Map content and controls remain managed by the independent Worker.

## Independent portal, Directory, and Data Room deployment

See [ops/PUBLIC-ARCHITECTURE.md](ops/PUBLIC-ARCHITECTURE.md) for the public
architecture and trust-boundary overview. Detailed interfaces, release
procedures, monitoring, and rollback runbooks are maintained in the private
operations repository.
The public read-only [workers/mcp/](workers/mcp/) server is the Alexa+ and other
client MCP boundary. It exposes approved searches, documents, financial
snapshots, events, and weather without write tools or upstream credentials.

This repository builds the portal and keeps the independent Directory Worker
source under `workers/directory/`. The separate public
`Westminster-HOA/westminster-hoa-data-room` repository owns the daily read-only
Drive sync, document assets, manifests, oversized R2 uploads, and its own Worker.
Neither pipeline clones or rebuilds the other repository.

Prerequisites: Node.js 20+, Python 3.11+, and the pinned Zensical dependency:

```sh
python3 -m pip install -r requirements.txt
node scripts/build.mjs
```

The build generates Zensical pages and the portal's `site/search.json`.
It removes legacy `site/files/`, `site/files_manifest.json`, and
`site/repo_index.json` from incremental output. An existing ignored
`shared-files/` checkout is no longer used. The legacy `--local` flag is accepted,
but all portal builds now run without an archive checkout.

The explorer fetches `https://data.westminsterhoa.com/files_manifest.json`
directly. File URLs are absolute and use that same origin. Ordinary documents
remain Worker static assets; oversized files remain in the existing
`westminster-hoa-data` R2 bucket. Preview URLs stay inline, while `/download/`
URLs explicitly return attachment headers for cross-origin downloads.
Existing portal `/files/*`, `/files_manifest.json`, and `/repo_index.json`
URLs redirect to the Data Room to preserve bookmarks and cached clients.

Chat reads local pages through `ASSETS` and the independent `repo_index.json`
through the `DATA_ROOM` service binding. The binding is required because
same-zone Worker routes cannot be called reliably through an ordinary fetch.
Archive outages do not prevent portal builds or ordinary page loads; the
explorer shows its existing Retry state and chat reports index failures.
No Office/PDF text extraction is performed for AI indexing.

The resident directory is isolated behind the `DIRECTORY` service binding to
`westminster-hoa-directory`. The portal's `/api/directory` route is only a proxy;
the directory password and Zoho credentials belong to the Directory Worker, not
the portal. The custom hostname `directory.westminsterhoa.com` routes to that
standalone Worker and accepts only `POST /api/directory`. The Worker reads the
current Zoho worksheet on unlock and returns only the displayed resident fields;
it does not retain or synchronize a second roster copy.

### Cloudflare Workers (current deployment)

1. Deploy `westminster-hoa-data-room` first, following that repository's README.
2. In the existing `westminster-hoa-portal` Worker's **Settings > Builds**, connect
   this portal repository with production branch `main`. Set the build command to
   `python3 -m pip install -r requirements.txt` and deploy command to
   `npx wrangler deploy`. Wrangler runs `node scripts/build.mjs` through the
   checked-in custom build configuration and uploads the `site/` static assets.
3. Keep direct Cloudflare Builds disabled. Run the reviewed GitHub
   `Release Workers` workflow instead; it uses Node 22 and Python 3.11.
4. Deploy `westminster-hoa-directory` from `workers/directory/`. Configure its
   `DIRECTORY_PASSWORD`, `ZOHO_REFRESH_TOKEN`, `ZOHO_CLIENT_ID`,
   `ZOHO_CLIENT_SECRET`, and `ZOHO_SHEET_WORKBOOK_ID` secrets in that Worker.
5. Deploy the portal with its checked-in `DATA_ROOM` and `DIRECTORY` service
   bindings. Keep all Workers in the same Cloudflare account.
6. Verify the archive manifest, preview/download links, and chat. Running the
   Drive workflow must deploy only the Data Room Worker, not this portal.

Do not configure any portal deploy hook in the Drive workflow. It invokes the
reviewed Data Room release workflow, and production promotion remains gated in
GitHub.

Focused checks: `node --test tests/decoupling.test.mjs`.

### Security-header baseline

The portal's approved response-header baseline is enforced in
`src/worker.js`. HTML responses use a per-request CSP nonce without
`unsafe-inline`, one-year HSTS with subdomains, clickjacking protection,
`nosniff`, `strict-origin-when-cross-origin`, and same-origin opener
isolation. The Worker replaces existing nonces in generated HTML; external
scripts and styles are intentionally not given a nonce.

Zensical search creates one Shadow DOM stylesheet dynamically. Its exact
SHA-256 hash is allowlisted in `style-src` so search remains functional
without weakening the whole CSP. Recompute and update that hash only after a
purposeful framework upgrade, then validate the page in Chromium and Safari.

On 2026-12-31, MDN HTTP Observatory reported **A+, 130/100, 12/12 tests
passed** for `westminsterhoa.com`. Treat that as a regression baseline rather
than a substitute for Aikido, release smoke tests, and browser verification.

## Explorer

The Data Room uses a centered, Dropbox-inspired read-only browser while retaining
the Cloudflare badge, GitHub source links, and overlay preview. List view has
sortable Name, Modified, and Size columns; a toolbar switches between list and
grid views and also sorts cards. Folders stay above files and unknown dates/sizes
stay last in either direction. View and sort choices persist while navigating
within the widget. On small screens, the list hides Size to preserve readable
names and dates; grid view still shows sizes.
Both the full explorer and Relevant Documents headers display "Cloudflare"
beside the existing orange cloud, including empty widget states.

Modified dates come from the independent archive's `modifiedAt` field, captured
from Drive during sync, and display in the visitor's local timezone. Hovering a
date shows its time. Missing dates (including manual R2 plat maps) display `--`,
not Git checkout dates. Older manifests without this field remain supported.
The explorer does not upload, edit, or delete documents; changes still originate
in Drive.

The Data Room is served directly at `/data-room/`. Do not add a redirect from
that path to itself: Workers processes redirect rules before serving the page.

The Data Room automatically mounts the full explorer at the root. Interior pages
use a separate, compact Relevant Documents widget at the bottom of their content.
To choose its folder, edit
the page's Markdown and set the folder path relative to the Data Room root:

```html
<div data-relevant-folder="Corporate Governance/Minutes"></div>
```

Paths must match the folder names exactly, including capitalization. Escape
`&` as `&amp;` and quotation marks as `&quot;` in the HTML attribute. An empty
value displays a message that no documents have been added; it does not display
the whole archive. A nonexistent folder displays an error. When a folder is
renamed or moved in the archive, update any pages that reference it. The widget
can browse subfolders and preview or download files, while the full Data Room
retains its own explorer controls. Its Cloudflare and GitHub header links back
to the source folder; list and grid views show available file metadata.

The full explorer also supports declarative mounts:

```html
<div id="page-files" data-cfw-folder="Corporate Records"></div>
```

The JavaScript API is also available:

```js
CloudflareFileWidget.mount({
  target: "#page-files",
  folder: "Corporate Records",
  repoUrl: "https://github.com/Westminster-HOA/westminster-hoa-data-room"
});
```

An early-loading page can queue calls before the script loads:

```js
window.CloudflareFileWidget = window.CloudflareFileWidget || {
  _queue: [],
  mount(config) { this._queue.push(config); }
};
CloudflareFileWidget.mount({ target: "#page-files", folder: "Corporate Records" });
```

The overlay dialog supports image, PDF, sandboxed text, and Microsoft Office
previews; Previous/Next and Left/Right cycle through files in the current folder.
Escape closes the dialog, and focus returns to the originating file button.
Clicking outside the dialog also closes it. DOCX files are fetched directly from
the archive and rendered in a script-disabled sandbox in the browser; formatting
may differ from Word. The bundled `docx-preview` 0.4.1 (Apache-2.0) and JSZip
3.10.2 (MIT) libraries load only for DOCX previews. Their licenses are in
`docs/assets/vendor/`. Failed or timed-out previews offer a download instead.
An embedded viewer can consume keyboard events while it has focus; the dialog
buttons remain available. Other Office formats use Microsoft's Office Web Viewer,
which requires a publicly reachable file URL and receives that URL when opened.

Folder/file GitHub links target the data-room repository's `shared-files/`
directory. 
R2-only files do not show misleading GitHub file links.

### R2 archive

Create a Standard-storage R2 bucket named `westminster-hoa-data`. In the bucket's
**Settings > Custom Domains**, connect `data.westminsterhoa.com` from the
`westminsterhoa.com` zone and enable public access. Use the bucket custom-domain
flow rather than manually inventing a DNS target. This hostname is for public
archive downloads, not the portal Worker.

Configure a bucket-scoped R2 Object Read & Write token and the data-room
repository's `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` secrets and `R2_ENDPOINT`
variable as documented in that repository. The automated upload step uses the
`files/` prefix and preserves the original relative paths. It publishes metadata
only after successful uploads, then the Workers deploy hook rebuilds the site.

TIFF previews fall back to download in browsers without TIFF support.

## Checks

```sh
node --test tests/data-room-build.test.mjs
node --check docs/assets/file-explorer.js
```

Tests exercise the actual build and repository checkout with disposable local
fixtures; they do not access Drive credentials or publish documents.
