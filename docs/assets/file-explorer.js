(function () {
  "use strict";
  if (window.CloudflareFileWidget?._ready) return;

  const DEFAULT_REPO = "https://github.com/Westminster-HOA/westminster-hoa-data-room";
  const DATA_ROOM_ORIGIN = globalThis.location?.hostname?.includes("-staging")
    ? "https://westminster-hoa-data-room-staging.westminster-hoa.workers.dev"
    : "https://data.westminsterhoa.com";
  const pending = [...(window.CloudflareFileWidget?._queue || [])];
  const mounted = new WeakSet();
  const imageTypes = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"]);
  const textTypes = new Set(["txt", "md", "csv", "json", "yml", "yaml", "py", "js", "sh", "toml"]);
  const officeTypes = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx"]);
  const icons = {
    cloud: '<svg viewBox="0 0 48 24" aria-hidden="true"><path fill="currentColor" d="M35 20H7a7 7 0 0 1-.6-14A11 11 0 0 1 27 5a8 8 0 0 1 10 8h2a5 5 0 0 1 0 10H23v-3h12Z"/></svg>',
    github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2.1c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.8.1-.8.1-.8 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.8-1.6-2.7-.3-5.5-1.4-5.5-6a4.7 4.7 0 0 1 1.2-3.2c-.1-.3-.5-1.6.2-3.2 0 0 1-.3 3.3 1.2a11.5 11.5 0 0 1 6 0C17.4 5.2 18.4 5.5 18.4 5.5c.7 1.6.3 2.9.2 3.2a4.7 4.7 0 0 1 1.2 3.2c0 4.6-2.8 5.7-5.5 6 .4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A12 12 0 0 0 12 .5Z"/></svg>',
    folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M3 5h7l2 3h9v12H3Z"/></svg>',
    file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M5 2h9l5 5v15H5Zm9 0v6h5M8 12h8M8 16h8"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M8 5h13M8 12h13M8 19h13M3 5h2M3 12h2M3 19h2"/></svg>',
    grid: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z"/></svg>',
    sort: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="m7 10 5 5 5-5"/></svg>',
    download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.7" d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>'
  };
  let manifestPromise;
  let modal;
  let docxRendererPromise;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const node = element("span", `cfw-icon cfw-${name}`);
    node.innerHTML = icons[name];
    return node;
  }

  function hostingBrand() {
    const brand = element("span", "cfw-hosting-brand");
    const cloud = icon("cloud");
    cloud.setAttribute("aria-hidden", "true");
    brand.append(cloud, element("span", "", "Cloudflare"));
    return brand;
  }

  function button(className, label, action) {
    const node = element("button", className, label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  function externalLink(className, label, href) {
    const node = element("a", className, label);
    node.href = href;
    node.target = "_blank";
    node.rel = "noopener noreferrer";
    return node;
  }

  function githubUrl(repoUrl, kind, filePath = "") {
    const suffix = filePath ? `/${filePath.split("/").map(encodeURIComponent).join("/")}` : "";
    return `${repoUrl.replace(/\/+$/, "")}/${kind}/main/shared-files${suffix}`;
  }

  function formatSize(size) {
    if (!Number.isFinite(size)) return "--";
    const unit = size >= 1048576 ? [1048576, "MiB"] : size >= 1024 ? [1024, "KiB"] : [1, "B"];
    return `${Number((size / unit[0]).toFixed(1))} ${unit[1]}`;
  }

  function metadata(file) {
    const parts = [file.ext.toUpperCase()];
    if (Number.isFinite(file.size)) parts.push(formatSize(file.size));
    if (file.external) parts.push("R2 archive");
    return parts.join(" / ");
  }

  function modifiedDate(item) {
    if (!item.modifiedAt) {
      const unknown = element("span", "cfw-date", "--");
      unknown.setAttribute("aria-label", "Modification date unavailable");
      unknown.title = "Original Drive modification date unavailable";
      return unknown;
    }
    const date = new Date(item.modifiedAt);
    const time = element("time", "cfw-date", date.toLocaleDateString(undefined, {
      year: "numeric", month: "short", day: "numeric"
    }));
    time.dateTime = item.modifiedAt;
    time.title = `Modified in Drive: ${date.toLocaleString()}`;
    return time;
  }

  function downloadLink(file, className = "cfw-dl-icon") {
    const url = new URL(file.url, location.origin);
    if (url.origin === DATA_ROOM_ORIGIN) url.pathname = `/download${url.pathname}`;
    const link = externalLink(className, "", url.href);
    link.append(icon("download"), element("span", "cfw-download-label", "Download"));
    link.download = file.name;
    link.setAttribute("aria-label", `Download ${file.name}`);
    link.title = `Download ${file.name}`;
    return link;
  }

  async function loadManifest() {
    if (!manifestPromise) {
      manifestPromise = (async () => {
        const response = await fetch(`${DATA_ROOM_ORIGIN}/files_manifest.json`);
        if (!response.ok) throw new Error(`Document manifest request failed (${response.status}).`);
        const data = await response.json();
        if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data[""])) {
          throw new Error("The document manifest has no root folder.");
        }
        for (const items of Object.values(data)) {
          if (!Array.isArray(items)) throw new Error("Invalid document folder.");
          for (const item of items) {
            if (!item || typeof item.name !== "string") throw new Error("Invalid document entry.");
            if (item.modifiedAt != null && (typeof item.modifiedAt !== "string" ||
                !Number.isFinite(Date.parse(item.modifiedAt)))) {
              throw new Error("Invalid document modification date.");
            }
            if (item.type === "folder") {
              if (typeof item.path !== "string" || !Object.hasOwn(data, item.path)) {
                throw new Error("The document manifest contains a broken folder link.");
              }
            } else if (item.type === "file") {
              if (typeof item.url !== "string" || typeof item.ext !== "string" ||
                  (!item.external && typeof item.path !== "string") ||
                  !["https:", "http:"].includes(new URL(item.url, location.origin).protocol)) {
                throw new Error("Invalid document URL or metadata.");
              }
            } else {
              throw new Error("Unknown document entry type.");
            }
          }
        }
        return data;
      })().catch(error => {
        manifestPromise = undefined;
        throw error;
      });
    }
    return manifestPromise;
  }

  function loadDocxRenderer() {
    if (!docxRendererPromise) {
      const loadScript = src => new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(new Error(`Unable to load DOCX preview library: ${src}`));
        };
        document.head.append(script);
      });
      const loading = (async () => {
        if (!window.JSZip) await loadScript("/assets/vendor/jszip-3.10.2.min.js");
        if (!window.docx?.renderAsync) await loadScript("/assets/vendor/docx-preview-0.4.1.min.js");
        if (!window.docx?.renderAsync) throw new Error("DOCX preview library did not initialize.");
        return window.docx;
      })();
      docxRendererPromise = loading;
      loading.catch(() => {
        if (docxRendererPromise === loading) docxRendererPromise = undefined;
      });
    }
    return docxRendererPromise;
  }

  function createModal() {
    const dialog = element("dialog", "cfw-modal");
    dialog.setAttribute("aria-labelledby", "cfw-preview-title");
    const wrapper = element("div", "cfw-modal-dialog");
    const bar = element("div", "cfw-modal-bar");
    const titleGroup = element("div", "cfw-modal-title-group");
    titleGroup.setAttribute("aria-live", "polite");
    const title = element("span", "cfw-modal-title");
    title.id = "cfw-preview-title";
    const meta = element("span", "cfw-modal-meta");
    titleGroup.append(title, meta);
    const actions = element("div", "cfw-modal-actions");
    const previous = button("cfw-modal-btn", "Previous", () => cycle(-1));
    const next = button("cfw-modal-btn", "Next", () => cycle(1));
    const github = externalLink("cfw-modal-btn", "", DEFAULT_REPO);
    github.append(icon("github"));
    const download = element("span");
    const close = button("cfw-modal-btn", "Close", () => dialog.close());
    actions.append(previous, next, github, download, close);
    bar.append(titleGroup, actions);
    const body = element("div", "cfw-modal-body");
    wrapper.append(bar, body);
    dialog.append(wrapper);
    document.body.append(dialog);
    let files = [];
    let index = 0;
    let repoUrl = DEFAULT_REPO;
    let previewRequest;
    let previousOverflow = "";
    let opener;

    function cycle(direction) {
      index = (index + direction + files.length) % files.length;
      renderPreview();
    }

    function fallback(file, message, isError = false) {
      const content = element("div", "cfw-preview-fallback");
      if (isError) content.setAttribute("role", "alert");
      content.append(
        element("div", "cfw-fallback-name", file.name),
        element("p", "cfw-fallback-sub", message),
        downloadLink(file, "cfw-modal-btn cfw-modal-primary")
      );
      body.replaceChildren(content);
    }

    async function renderPreview() {
      previewRequest?.abort();
      const request = new AbortController();
      previewRequest = request;
      const { signal } = request;
      const file = files[index];
      title.textContent = file.name;
      meta.textContent = `${index + 1} of ${files.length} / ${metadata(file)}`;
      previous.disabled = next.disabled = files.length < 2;
      github.hidden = Boolean(file.external);
      if (!file.external) {
        github.href = githubUrl(repoUrl, "blob", file.path);
        github.setAttribute("aria-label", `View ${file.name} on GitHub`);
      }
      download.replaceChildren(downloadLink(file, "cfw-modal-btn cfw-modal-primary"));
      body.replaceChildren();
      const absoluteUrl = new URL(file.url, location.origin).href;

      if (imageTypes.has(file.ext)) {
        const wrap = element("div", "cfw-preview-img-wrap");
        const image = element("img");
        image.alt = file.name;
        image.addEventListener("error", () => {
          if (!signal.aborted) fallback(file, "The image could not be loaded. Try downloading it.", true);
        });
        image.src = absoluteUrl;
        wrap.append(image);
        body.append(wrap);
      } else if (file.ext === "docx") {
        const status = element("p", "cfw-status", "Loading document preview...");
        status.setAttribute("role", "status");
        body.append(status);
        const timeout = setTimeout(() => {
          if (signal.aborted) return;
          if (!window.docx?.renderAsync) docxRendererPromise = undefined;
          request.abort();
          fallback(file, "The document preview timed out. Try downloading it.", true);
        }, 30000);
        signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
        try {
          const [response, renderer] = await Promise.all([
            fetch(absoluteUrl, { signal }),
            loadDocxRenderer()
          ]);
          if (!response.ok) throw new Error(`DOCX preview request failed (${response.status}).`);
          const data = await response.arrayBuffer();
          if (signal.aborted) return;
          const frame = element("iframe", "cfw-preview-frame");
          frame.title = `Preview of ${file.name}`;
          frame.setAttribute("sandbox", "allow-same-origin");
          frame.hidden = true;
          frame.addEventListener("load", async () => {
            if (signal.aborted) return;
            try {
              const doc = frame.contentDocument;
              if (!doc?.body || !doc.head) throw new Error("DOCX preview frame is unavailable.");
              await renderer.renderAsync(data, doc.body, doc.head, {
                renderAltChunks: false,
                useBase64URL: true
              });
              if (signal.aborted) return;
              clearTimeout(timeout);
              status.remove();
              frame.hidden = false;
            } catch (error) {
              clearTimeout(timeout);
              if (signal.aborted) return;
              console.error("File explorer DOCX preview:", error);
              fallback(file, "The document preview could not be loaded. Try downloading it.", true);
            }
          }, { once: true });
          frame.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data: blob:"><style>body{margin:0;background:#e8e8e8}.docx-wrapper{padding:16px!important}</style>`;
          body.append(frame);
        } catch (error) {
          clearTimeout(timeout);
          if (signal.aborted) return;
          console.error("File explorer DOCX preview:", error);
          fallback(file, "The document preview could not be loaded. Try downloading it.", true);
        }
      } else if (file.ext === "pdf" || officeTypes.has(file.ext)) {
        const frame = element("iframe", "cfw-preview-frame");
        frame.title = `Preview of ${file.name}`;
        frame.src = file.ext === "pdf"
          ? absoluteUrl
          : `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(absoluteUrl)}`;
        body.append(frame);
      } else if (textTypes.has(file.ext)) {
        const status = element("p", "cfw-status", "Loading preview...");
        status.setAttribute("role", "status");
        body.append(status);
        try {
          const response = await fetch(absoluteUrl, { signal });
          if (!response.ok) throw new Error(`Text preview request failed (${response.status}).`);
          const text = await response.text();
          if (signal.aborted) return;
          const pre = element("pre", "", text);
          const frame = element("iframe", "cfw-preview-frame");
          frame.title = `Preview of ${file.name}`;
          frame.setAttribute("sandbox", "");
          frame.srcdoc = '<!doctype html><meta charset="utf-8"><style>body{margin:16px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.6 monospace}</style>' + pre.outerHTML;
          body.replaceChildren(frame);
        } catch (error) {
          if (signal.aborted) return;
          console.error("File explorer preview:", error);
          fallback(file, "The text preview could not be loaded. Try downloading it.", true);
        }
      } else {
        fallback(file, "This file type has no browser preview. Download it to view on your device.");
      }
    }

    dialog.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        dialog.close();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        cycle(event.key === "ArrowLeft" ? -1 : 1);
      }
    });
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
      previewRequest?.abort();
      body.replaceChildren();
      document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
    });
    return {
      close: () => { if (dialog.open) dialog.close(); },
      open(folderFiles, selectedFile, repository) {
        files = folderFiles;
        index = files.indexOf(selectedFile);
        repoUrl = repository;
        opener = document.activeElement;
        previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        renderPreview();
        dialog.showModal();
        close.focus();
      }
    };
  }

  async function mount(options) {
    const { target, folder = "", repoUrl = DEFAULT_REPO } = options;
    const container = typeof target === "string" ? document.querySelector(target) : target;
    if (!container) {
      pending.push(options);
      return;
    }
    if (mounted.has(container)) return;
    mounted.add(container);
    container.classList.add("cfw-card");
    const loading = element("p", "cfw-empty", "Loading documents...");
    loading.setAttribute("role", "status");
    container.replaceChildren(loading);
    try {
      const repository = new URL(repoUrl);
      if (!["https:", "http:"].includes(repository.protocol)) throw new Error("Invalid repository URL.");
      const data = await loadManifest();
      if (!Object.hasOwn(data, folder)) throw new Error(`Document folder "${folder}" was not found.`);
      const rootFolder = folder;
      let view = "list";
      let sortBy = "name";
      let sortDirection = 1;

      function sortedItems(items) {
        const value = item => sortBy === "modifiedAt" ? (item.modifiedAt ? Date.parse(item.modifiedAt) : null)
          : sortBy === "size" ? (Number.isFinite(item.size) ? item.size : null) : item.name;
        return [...items].sort((a, b) => {
          if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
          const av = value(a);
          const bv = value(b);
          if (av === null && bv !== null) return 1;
          if (bv === null && av !== null) return -1;
          const comparison = av === null ? 0 : sortBy === "name"
            ? av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" }) : av - bv;
          return comparison * sortDirection || a.name.localeCompare(b.name, undefined, { numeric: true });
        });
      }

      function render(currentFolder) {
        const items = sortedItems(data[currentFolder]);
        const header = element("div", "cfw-header");
        const left = element("div", "cfw-header-left");
        const brand = hostingBrand();
        const crumbs = element("nav", "cfw-breadcrumbs");
        crumbs.setAttribute("aria-label", "Document folders");
        const trail = [{ name: rootFolder.split("/").at(-1) || "Data Room", path: rootFolder }];
        const suffix = currentFolder.slice(rootFolder ? rootFolder.length + 1 : 0);
        let breadcrumbPath = rootFolder;
        for (const name of suffix.split("/").filter(Boolean)) {
          breadcrumbPath = breadcrumbPath ? `${breadcrumbPath}/${name}` : name;
          trail.push({ name, path: breadcrumbPath });
        }
        trail.forEach((part, position) => {
          if (position) crumbs.append(element("span", "", "/"));
          const crumb = button("cfw-crumb", part.name, () => {
            render(part.path);
            container.querySelector('[aria-current="page"]').focus();
          });
          if (position === trail.length - 1) crumb.setAttribute("aria-current", "page");
          crumbs.append(crumb);
        });
        left.append(brand, crumbs);
        const onlyArchive = items.length > 0 && items.every(item => item.external);
        const github = externalLink("cfw-github-link", "", githubUrl(repoUrl, "tree", onlyArchive ? "" : currentFolder));
        github.setAttribute("aria-label", onlyArchive ? "View synced documents on GitHub" : "View this folder on GitHub");
        github.hidden = onlyArchive;
        github.append(icon("github"), element("span", "", "Source"));
        header.append(left, github);
        const toolbar = element("div", "cfw-toolbar");
        const count = element("span", "cfw-count", `${items.length} ${items.length === 1 ? "item" : "items"}`);
        count.setAttribute("role", "status");
        const controls = element("div", "cfw-controls");
        const sortLabel = element("label", "cfw-sort-label", "Sort");
        const sortSelect = element("select", "cfw-sort-select");
        sortSelect.setAttribute("aria-label", "Sort documents");
        for (const [value, label] of [
          ["name:1", "Name (A-Z)"], ["name:-1", "Name (Z-A)"],
          ["modifiedAt:-1", "Modified (newest)"], ["modifiedAt:1", "Modified (oldest)"],
          ["size:1", "Size (smallest)"], ["size:-1", "Size (largest)"]
        ]) {
          const option = element("option", "", label);
          option.value = value;
          sortSelect.append(option);
        }
        sortSelect.value = `${sortBy}:${sortDirection}`;
        sortSelect.addEventListener("change", () => {
          const [key, direction] = sortSelect.value.split(":");
          sortBy = key;
          sortDirection = Number(direction);
          render(currentFolder);
          container.querySelector(".cfw-sort-select").focus();
        });
        sortLabel.append(sortSelect);
        const views = element("div", "cfw-views");
        views.setAttribute("role", "group");
        views.setAttribute("aria-label", "Document view");
        for (const mode of ["list", "grid"]) {
          const toggle = button(`cfw-view cfw-view-${mode}`, "", () => {
            view = mode;
            render(currentFolder);
            container.querySelector(`.cfw-view-${mode}`).focus();
          });
          toggle.append(icon(mode));
          toggle.setAttribute("aria-label", `${mode === "list" ? "List" : "Grid"} view`);
          toggle.setAttribute("aria-pressed", String(view === mode));
          toggle.title = `${mode === "list" ? "List" : "Grid"} view`;
          views.append(toggle);
        }
        controls.append(sortLabel, views);
        toolbar.append(count, controls);
        const list = element(view === "list" ? "table" : "ul", view === "list" ? "cfw-table" : "cfw-grid-list");
        list.setAttribute("aria-label", `Documents in ${trail.at(-1).name}`);
        let rows = list;
        if (view === "list") {
          const head = element("thead");
          const headings = element("tr");
          for (const [key, label] of [["name", "Name"], ["modifiedAt", "Modified"], ["size", "Size"]]) {
            const cell = element("th", `cfw-column-${key}`);
            cell.scope = "col";
            cell.setAttribute("aria-sort", sortBy === key ? (sortDirection === 1 ? "ascending" : "descending") : "none");
            const sort = button(`cfw-sort-button cfw-sort-${key}`, label, () => {
              sortDirection = sortBy === key ? -sortDirection : key === "modifiedAt" ? -1 : 1;
              sortBy = key;
              render(currentFolder);
              container.querySelector(`.cfw-sort-${key}`).focus();
            });
            if (sortBy === key) {
              const indicator = icon("sort");
              if (sortDirection === 1) indicator.classList.add("cfw-sort-ascending");
              sort.append(indicator);
            }
            cell.append(sort);
            headings.append(cell);
          }
          const actionHeading = element("th", "cfw-column-actions");
          actionHeading.scope = "col";
          actionHeading.append(element("span", "cfw-visually-hidden", "Download"));
          headings.append(actionHeading);
          head.append(headings);
          rows = element("tbody");
          list.append(head, rows);
        }
        const files = items.filter(item => item.type === "file");
        for (const item of items) {
          const row = element(view === "list" ? "tr" : "li", "cfw-row");
          const open = button(`cfw-open${item.type === "folder" ? " cfw-folder" : ""}`, "", () => {
            if (item.type === "folder") {
              render(item.path);
              container.querySelector('[aria-current="page"]').focus();
            } else {
              modal ||= createModal();
              modal.open(files, item, repoUrl);
            }
          });
          open.setAttribute("aria-label", `${item.type === "folder" ? "Open folder" : "Preview"} ${item.name}`);
          open.title = item.name;
          open.append(icon(item.type), element("span", "cfw-name", item.name));
          if (view === "list") {
            const name = element("td", "cfw-column-name");
            name.append(open);
            const modified = element("td", "cfw-column-modifiedAt");
            modified.append(modifiedDate(item));
            const size = element("td", "cfw-column-size", item.type === "file" ? formatSize(item.size) : "--");
            const actions = element("td", "cfw-column-actions");
            if (item.type === "file") actions.append(downloadLink(item));
            row.append(name, modified, size, actions);
          } else {
            const details = element("div", "cfw-grid-details");
            details.append(
              element("span", "cfw-meta", item.type === "folder" ? "Folder" : metadata(item)),
              modifiedDate(item)
            );
            row.append(open, details);
            if (item.type === "file") row.append(downloadLink(item));
          }
          rows.append(row);
        }
        container.replaceChildren(header, toolbar, list);
        if (!items.length) container.append(element("p", "cfw-empty", "This folder is empty."));
      }
      render(folder);
    } catch (error) {
      console.error("File explorer:", error);
      const message = element("p", "cfw-error", `Unable to load documents. ${error.message}`);
      message.setAttribute("role", "alert");
      const retry = button("cfw-crumb", "Retry", () => {
        manifestPromise = undefined;
        mounted.delete(container);
        mount(options);
      });
      container.replaceChildren(message, retry);
    }
  }

  async function mountRelevantDocuments(container) {
    if (mounted.has(container)) return;
    mounted.add(container);
    container.classList.add("relevant-documents");
    const rootFolder = container.dataset.relevantFolder.trim();
    function branding(folder, onlyArchive = false) {
      const row = element("div", "relevant-documents-branding");
      const brand = hostingBrand();
      const github = externalLink("cfw-github-link", "", githubUrl(DEFAULT_REPO, "tree", onlyArchive ? "" : folder));
      github.setAttribute("aria-label", "View this folder on GitHub");
      github.hidden = onlyArchive;
      github.append(icon("github"), element("span", "", "Source"));
      row.append(brand, github);
      return row;
    }
    if (!rootFolder) {
      const header = element("div", "relevant-documents-header");
      header.append(branding("", true));
      container.replaceChildren(header, element("p", "relevant-documents-message", "No relevant documents have been added to this page yet."));
      return;
    }

    const loading = element("p", "relevant-documents-message", "Loading documents...");
    loading.setAttribute("role", "status");
    container.replaceChildren(loading);
    try {
      const data = await loadManifest();
      if (!Object.hasOwn(data, rootFolder)) throw new Error(`Document folder "${rootFolder}" was not found.`);
      let view = "list";

      function render(folder) {
        const items = [...data[folder]].sort((a, b) =>
          (a.type === b.type ? 0 : a.type === "folder" ? -1 : 1) ||
          a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
        );
        const header = element("div", "relevant-documents-header");
        const onlyArchive = items.length > 0 && items.every(item => item.external);
        const titleRow = element("div", "relevant-documents-title-row");
        const title = element("div", "relevant-documents-title");
        const path = element("span", "relevant-documents-path",
          folder === rootFolder ? rootFolder.split("/").at(-1) : folder.slice(rootFolder.length + 1));
        if (folder !== rootFolder) {
          const parent = folder.slice(0, folder.lastIndexOf("/"));
          title.append(button("relevant-documents-back", "Back", () => {
            render(parent);
            container.querySelector(".relevant-documents-path").focus();
          }));
        }
        path.tabIndex = -1;
        title.append(path, element("span", "relevant-documents-count", `${items.length} ${items.length === 1 ? "item" : "items"}`));
        const views = element("div", "cfw-views");
        views.setAttribute("role", "group");
        views.setAttribute("aria-label", "Document view");
        for (const mode of ["list", "grid"]) {
          const toggle = button(`cfw-view relevant-documents-view-${mode}`, "", () => {
            view = mode;
            render(folder);
            container.querySelector(`.relevant-documents-view-${mode}`).focus();
          });
          toggle.append(icon(mode));
          toggle.setAttribute("aria-label", `${mode === "list" ? "List" : "Grid"} view`);
          toggle.setAttribute("aria-pressed", String(view === mode));
          views.append(toggle);
        }
        titleRow.append(title, views);
        header.append(branding(folder, onlyArchive), titleRow);
        const list = element("ul", `relevant-documents-list relevant-documents-${view}`);
        const files = items.filter(item => item.type === "file");
        for (const item of items) {
          const row = element("li", "relevant-documents-row");
          const open = button("relevant-documents-open", "", () => {
            if (item.type === "folder") {
              render(item.path);
              container.querySelector(".relevant-documents-path").focus();
            } else {
              modal ||= createModal();
              modal.open(files, item, DEFAULT_REPO);
            }
          });
          open.setAttribute("aria-label", `${item.type === "folder" ? "Open folder" : "Preview"} ${item.name}`);
          const details = element("span", "relevant-documents-details");
          details.append(element("span", "relevant-documents-name", item.name));
          const meta = element("span", "relevant-documents-meta", item.type === "folder" ? "Folder" : metadata(item));
          if (item.modifiedAt) {
            meta.append(document.createTextNode(" · "), modifiedDate(item));
          }
          details.append(meta);
          open.append(icon(item.type), details);
          row.append(open);
          if (item.type === "file") row.append(downloadLink(item));
          list.append(row);
        }
        container.replaceChildren(header);
        if (items.length) container.append(list);
        else container.append(element("p", "relevant-documents-message", "This folder is empty."));
      }
      render(rootFolder);
    } catch (error) {
      console.error("Relevant documents:", error);
      const message = element("p", "relevant-documents-message", `Unable to load documents. ${error.message}`);
      message.setAttribute("role", "alert");
      const retry = button("relevant-documents-back", "Retry", () => {
        manifestPromise = undefined;
        mounted.delete(container);
        mountRelevantDocuments(container);
      });
      container.replaceChildren(message, retry);
    }
  }

  function initialize() {
    modal?.close();
    pending.splice(0).forEach(options => mount(options));
    document.querySelectorAll("[data-cfw-folder]").forEach(container => mount({
      target: container,
      folder: container.dataset.cfwFolder,
      repoUrl: container.dataset.cfwRepoUrl || DEFAULT_REPO
    }));
    document.querySelectorAll("[data-relevant-folder]").forEach(mountRelevantDocuments);
  }

  window.CloudflareFileWidget = { mount, _ready: true };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
  if (typeof document$ !== "undefined") document$.subscribe(initialize);
})();
