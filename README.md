# westminster-hoa-portal

Westminster at Crabapple HOA website, built with Zensical.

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
- `site/files_manifest.json`: folder entries and five external R2 plat maps
- `site/repo_index.json`: supported text files, limited to 6,000 characters each

Missing input, symlinks, and assets over **25 MiB (26,214,400 bytes)** fail the
build explicitly. Deleted documents are removed from subsequent builds.
Files exactly at the limit are accepted. Large non-TIFF assets need a separately
configured R2 entry; they are not silently dropped. No Office/PDF text extraction
is performed for AI indexing.

### Cloudflare Pages (v7 deployment target)

1. Push the data-room workflow to `main` and run its first successful Drive sync.
2. Connect this portal repository, production branch `main`, framework preset
   **None**, output directory **site**, and build command:
   `python3 -m pip install -r requirements.txt && node scripts/build.mjs`.
3. Set `PYTHON_VERSION=3.11` and `NODE_VERSION=22` in the build environment.
   Keep the existing API secrets on the portal project.
4. Create a Pages deploy hook targeting `main`. Store its URL as
   `CF_PAGES_DEPLOY_HOOK` in the **data-room repository's Actions secrets**.
5. Re-run the Drive workflow to verify sync, portal rebuild, and live previews.

The build requires unauthenticated read access to the public data-room
repository. Never put a token in the clone URL. The existing Workers adapter
is retained; Wrangler's custom build now uses the same build script, with
Python dependencies installed beforehand. The Pages deploy hook is for a Pages
project, not a replacement for a Workers deployment trigger.

For offline/local work, prepare an ignored `shared-files/` directory and use
`node scripts/build.mjs --local` to avoid replacing it from GitHub.

## Explorer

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
directory. R2-only files do not show misleading GitHub file links.

### R2 archive

Upload `Plat_Map_1.tiff` through `Plat_Map_5.tiff` to
`https://archive.westminsterhoa.com/`. The manifest makes the Plat Maps folder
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
