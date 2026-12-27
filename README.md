# westminster-hoa-portal

Westminster at Crabapple HOA website, built with Zensical.

## Header logo

Use WebP for site image assets. Pages marked `is_homepage: true` use
`Westminster-Logo-White.webp`. All other pages use `Westminster-Logo-Black.webp`,
converted losslessly from the supplied black logo with transparency preserved.
Both logos render at 56px high, or 44px on screens up to 768px wide, with their
original aspect ratios.

The transparent 64px WebP favicon is derived from the black logo, with its
padding trimmed and the mark centered on a square canvas. Dark browser themes
use a white version of the same mark; both retain transparent backgrounds.

The header uses a single 64px row with the logo, desktop navigation links,
an icon-only search button, and the homepage weather widget.
The search icon is centered without a filled button background, with a visible
keyboard-focus outline. The homepage's active navigation item uses a short,
subtle white indicator.
Below its 76.25em breakpoint (1,220px at the default root size), the hamburger
opens the navigation drawer on every page, including the homepage and Data Room.
The homepage header starts transparent and gains a neutral charcoal tint and
blur after scrolling 24px; its navigation tabs remain transparent.
The landing cards share the header's clear background at the top and its
translucent charcoal background and blur when scrolled.

## Landing layout

The homepage body is a single full-height photo landing area. Its four
quick-access cards sit inside the image at the bottom, followed directly by the
footer. Welcome sits below the header at the upper-left, aligned with the logo,
leaving the entrance monuments and street unobstructed. The title stays in normal
flow to avoid overlapping the cards. Cards use four columns on desktop, two on tablets, and one on phones;
the landing area can grow vertically on small screens to avoid clipping.
Welcome uses medium-weight IBM Plex Sans with slightly open spacing and a
soft shadow. A localized upper-left gradient improves readability without a
visible text panel.
Cards show Community, ACC, Directory, and Data Room, each with a short description
and a decorative icon to the left of its title. Noun Project icons are converted
losslessly to WebP. Their creator credits, source
links, and CC BY 3.0 license are listed in the Legal page's Icon Credits section.
The footer stays black with light text. Its white logo sits to the left of the
mailing address, vertically centered. A separate bottom row pairs the 2027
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
The widget's temperature uses regular (400) font weight; this styling lives in
the separate Worker's source, not the portal stylesheet.

## Data Room build and deployment

The separate public `justin-lelacheur/westminster-hoa-data-room` repository owns
the daily read-only Google Drive sync. Its mirror is in `shared-files/`, not
the repository root. Publish only documents approved for public distribution.
The password-protected resident roster does not belong in this mirror.

Prerequisites: Git, Node.js 20+, Python 3.11+, and the pinned Zensical dependency:

```sh
python3 -m pip install -r requirements.txt
node scripts/build.mjs
```

The build checks out the data-room repository's `main` branch, replaces the
ignored local `shared-files/` mirror, builds Zensical, and generates:

- `site/files/`: mirrored documents, excluding TIFFs and desktop metadata
- `site/files_manifest.json`: folder entries, automatically uploaded oversized
  documents, and five external R2 plat maps
- `site/repo_index.json`: supported text files, limited to 6,000 characters each

The Drive workflow uploads documents over **25 MiB (26,214,400 bytes)** to R2
and commits their metadata as `r2-files.json` rather than large GitHub blobs.
The build checks out this metadata as `shared-files/.r2-files.json` and merges
it into the explorer's original folder tree. No metadata file is exposed as
a document or AI search entry.

Missing input, symlinks, malformed R2 metadata, and unprocessed assets still over
25 MiB fail the build explicitly. Deleted documents are removed from subsequent
builds. Files exactly at the limit remain normal site assets. No Office/PDF text
extraction is performed for AI indexing.

### Cloudflare Workers (current deployment)

1. Push the data-room workflow to `main` and run its first successful Drive sync.
2. In the existing `westminster-hoa-portal` Worker's **Settings > Builds**, connect
   this portal repository with production branch `main`. Set the build command to
   `python3 -m pip install -r requirements.txt` and deploy command to
   `npx wrangler deploy`. Wrangler runs `node scripts/build.mjs` through the
   checked-in custom build configuration and uploads the `site/` static assets.
3. Set `PYTHON_VERSION=3.11` and `NODE_VERSION=22` in the build environment.
   Keep the existing API secrets on the Worker.
4. Under **Settings > Builds > Deploy Hooks**, create a hook for `main`. Store
   its URL as `CF_WORKERS_DEPLOY_HOOK` in the **data-room repository's Actions
   secrets**. A Pages deploy hook is not used.
5. Re-run the Drive workflow to verify sync, portal rebuild, and live previews.

The build requires unauthenticated read access to the public data-room
repository. Never put a token in the clone URL. Regular documents travel from
Drive to GitHub to the Worker's static assets. Oversized documents go from Drive
to R2 through the GitHub Action, with their metadata in GitHub. There is no need
to copy the ordinary GitHub files into R2.

For offline/local work, prepare an ignored `shared-files/` directory and use
`node scripts/build.mjs --local` to avoid replacing it from GitHub.

## Explorer

The Data Room is served directly at `/data-room/`. Do not add a redirect from
that path to itself: Workers processes redirect rules before serving the page.

The Data Room automatically mounts at the root. Scoped widgets are active for
`ACC`, `Governing Documents`, `Meetings & Minutes`, `Financials`, and `Insurance`.
These names must exactly match Drive folders; a missing folder displays an
explicit error with a Retry button.

Use declarative mounts for pages, including instant-navigation compatibility:

```html
<div id="page-files" data-cfw-folder="ACC"></div>
```

The JavaScript API is also available:

```js
CloudflareFileWidget.mount({
  target: "#page-files",
  folder: "ACC",
  repoUrl: "https://github.com/justin-lelacheur/westminster-hoa-data-room"
});
```

An early-loading page can queue calls before the script loads:

```js
window.CloudflareFileWidget = window.CloudflareFileWidget || {
  _queue: [],
  mount(config) { this._queue.push(config); }
};
CloudflareFileWidget.mount({ target: "#page-files", folder: "ACC" });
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
