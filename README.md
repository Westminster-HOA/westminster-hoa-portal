# westminster-hoa-portal

Westminster at Crabapple HOA website, built with Zensical.

## Header logo

Use WebP for site image assets. Pages marked `is_homepage: true` use
`Westminster-Logo-White.webp`. All other pages use `Westminster-Logo-Black.webp`.
Both are 384px lossless WebP exports from the original high-resolution artwork,
with excess transparent padding trimmed and transparency preserved. Keep these
high-density exports rather than enlarging the old 250px black logo.
Header and footer logos render at 72px high, or 64px on screens up to 768px wide,
with their original aspect ratios.

The transparent 64px WebP favicon is derived from the black logo, with its
padding trimmed and the mark centered on a square canvas. Dark browser themes
use a white version of the same mark; both retain transparent backgrounds.

The header uses an 80px row (72px on phones) with the logo, desktop navigation links,
an icon-only search button, and the homepage weather widget.
It keeps 16px of padding at both edges. Below 360px, the homepage uses two rows:
logo and weather above, menu and search below, retaining all four controls.
The search icon is centered without a filled button background, with a visible
keyboard-focus outline. The homepage's active navigation item uses a short,
subtle white indicator.
Top navigation appears from 60em (960px at the default browser font size).
Below that width, every page uses the hamburger drawer; widening the window
closes an open drawer. Interior pages use three columns from 960px: a 220px
navigation rail, flexible content column, and 200px table of contents, separated
by 30px gutters. The centered layout has a 1,240px maximum width and 24px outer
margins (20px on phones). Sidebar positioning is explicitly reset at this same
breakpoint so the native drawer and floating table of contents cannot overlap
the desktop article. The homepage and Data Room keep their separate layouts.
Sidebar groups use Zensical's native collapsible navigation. Only the current
page's ancestor groups start expanded; unrelated sections and subgroups stay
collapsed. User toggles are not reset when the drawer opens or the page updates.
The menu starts with Home; the theme's duplicate site-name heading is hidden.
Do not force nested navigation lists visible or check every navigation toggle.
Shared page layouts, sidebar breakpoints, section labels (`wm-page-eyebrow`),
header, and footer styling live in `docs/assets/westminster-theme.css`, not
duplicated inline styles. The template sets the page class in the head before
content renders. Interior pages retain the theme's shared typography; the Data
Room keeps its wider layout. On compact screens, the floating table-of-contents
control sits above the AI button rather than underneath it.
Interior copyright and Legal links wrap together on the left so floating controls
cannot cover the Legal link.
The homepage header starts transparent and gains a neutral charcoal tint and
blur after scrolling 24px; its navigation tabs remain transparent.
The landing cards share the header's clear background at the top and its
translucent charcoal background and blur when scrolled.

## Landing layout

The homepage body is a single full-height photo landing area. Its four
quick-access cards sit inside the image at the bottom, followed directly by the
footer. There is no visible landing-page heading, leaving the entrance monuments
and street unobstructed. The hero aligns its cards to the bottom.
Cards use four columns on desktop, two on tablets, and one on phones;
the landing area can grow vertically on small screens to avoid clipping.
Cards show Community, ACC, Directory, and Data Room, each with a short description
and a decorative icon to the left of its title. Noun Project icons are converted
losslessly to WebP. Their creator credits, source
links, and CC BY 3.0 license are listed in the Legal page's Icon Credits section.
Previous/next-page navigation stays white with dark links, matching the body on
every document page. The mailing-address and legal footer below it stays black
with light text. Its white logo sits to the left of the
mailing address, vertically centered with a 16px gap. The address uses 14px text
and 1.5 line spacing, with a smaller 13px label. A separate bottom row pairs the 2027
copyright with one Legal link; the copyright can wrap on narrow screens.
The Legal page links to the privacy/cookie policy and terms.
The footer logo uses the same responsive sizing as the header logo.

## Fonts and icons

The fonts referenced by `docs/stylesheets/fonts.css` are bundled in
`docs/images/fonts/`: IBM Plex Sans (300, 400, 500, 700) and IBM Plex Mono
(400, 700), including italics. These Latin WOFF2 files are from the
[Fontsource distribution](https://fontsource.org/), with IBM's SIL Open Font
License included as `OFL.txt`. Keep all referenced files when updating fonts;
the site makes no runtime requests to an external font provider.

The four card icons use Juicy Fish's outline designs: location pin, pencil,
two people, and folder. Preserve the corresponding Legal-page credits when
replacing their WebP assets.

## Homepage weather

The homepage embeds the existing `tempest-widget` Cloudflare Worker at
`https://weather.westminsterhoa.com/`. That hostname is configured as a Worker
Custom Domain, not a portal route. Weather Worker updates do not require a
portal rebuild; the iframe loads independently in the browser.
The widget matches the logo's 72px height (64px on phones). Its temperature uses
36px type (28px on phones) with regular (400) weight. Conditions wrap within the
available space rather than running off the edge. These internal styles live in
the separate Worker's source; the portal stylesheet controls the iframe size.

## Independent portal and Data Room deployment

This repository builds only the portal. The separate public
`justin-lelacheur/westminster-hoa-data-room` repository owns the daily read-only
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

### Cloudflare Workers (current deployment)

1. Deploy `westminster-hoa-data-room` first, following that repository's README.
2. In the existing `westminster-hoa-portal` Worker's **Settings > Builds**, connect
   this portal repository with production branch `main`. Set the build command to
   `python3 -m pip install -r requirements.txt` and deploy command to
   `npx wrangler deploy`. Wrangler runs `node scripts/build.mjs` through the
   checked-in custom build configuration and uploads the `site/` static assets.
3. Set `PYTHON_VERSION=3.11` and `NODE_VERSION=22` in the build environment.
   Keep the existing API secrets on the Worker.
4. Deploy the portal with its checked-in `DATA_ROOM` service binding pointing at
   `westminster-hoa-data-room`. Keep both Workers in the same Cloudflare account.
5. Verify the archive manifest, preview/download links, and chat. Running the
   Drive workflow must deploy only the Data Room Worker, not this portal.

Do not configure a portal deploy hook in the Drive workflow. Its replacement,
`DATA_ROOM_DEPLOY_HOOK`, belongs to the Data Room Worker. After verifying the
cutover, the unused `CF_WORKERS_DEPLOY_HOOK` repository secret can be removed.

Focused checks: `node --test tests/decoupling.test.mjs`.

## Explorer

The Data Room uses a centered, Dropbox-inspired read-only browser while retaining
the Cloudflare badge, GitHub source links, and full-screen preview. List view has
sortable Name, Modified, and Size columns; a toolbar switches between list and
grid views and also sorts cards. Folders stay above files and unknown dates/sizes
stay last in either direction. View and sort choices persist while navigating
within the widget. On small screens, the list hides Size to preserve readable
names and dates; grid view still shows sizes.

Modified dates come from the independent archive's `modifiedAt` field, captured
from Drive during sync, and display in the visitor's local timezone. Hovering a
date shows its time. Missing dates (including manual R2 plat maps) display `--`,
not Git checkout dates. Older manifests without this field remain supported.
The explorer does not upload, edit, or delete documents; changes still originate
in Drive.

The Data Room is served directly at `/data-room/`. Do not add a redirect from
that path to itself: Workers processes redirect rules before serving the page.

The Data Room automatically mounts at the root. Scoped widgets use
`Corporate Records`, `Corporate Governance/Minutes`, `Finance`, and `Insurance`.
These names must exactly match Drive folders; a missing folder displays an
explicit error with a Retry button.
ACC forms have no matching archive folder yet, so that page explicitly says
they are not published and links to the Data Room instead of mounting a broken
widget.

Use declarative mounts for pages, including instant-navigation compatibility:

```html
<div id="page-files" data-cfw-folder="Corporate Records"></div>
```

The JavaScript API is also available:

```js
CloudflareFileWidget.mount({
  target: "#page-files",
  folder: "Corporate Records",
  repoUrl: "https://github.com/justin-lelacheur/westminster-hoa-data-room"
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

The full-screen dialog supports image, PDF, sandboxed text, and Microsoft Office
previews; Previous/Next and Left/Right cycle through files in the current folder.
Escape closes the dialog, and focus returns to the originating file button.
An embedded viewer can consume keyboard events while it has focus; the dialog
buttons remain available. Office preview requires a publicly reachable file URL
and sends that URL to Microsoft's Office Web Viewer when opened.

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

Upload `Plat_Map_1.tiff` through `Plat_Map_5.tiff` to the bucket root so they are
served from `https://data.westminsterhoa.com/`. Download the originals from Drive
or upload local originals directly; these large TIFFs intentionally never pass
through GitHub. The manifest makes the Plat Maps folder
reachable even when Drive has no such folder. R2 sizes are shown as unknown
instead of publishing unverified placeholder sizes.

TIFF previews fall back to download. Configure each R2 object's
`Content-Disposition: attachment; filename="Plat_Map_N.tiff"` metadata for
reliable cross-origin downloads; browsers may ignore the HTML download attribute
on another origin. Confirm the five public URLs return successfully before launch.

## Checks

```sh
node --test tests/data-room-build.test.mjs
node --check docs/assets/file-explorer.js
```

Tests exercise the actual build and repository checkout with disposable local
fixtures; they do not access Drive credentials or publish documents.
