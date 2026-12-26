/* ==================================================================
 * Faradars Downloader — manager.js
 * ================================================================== */

const $ = (id) => document.getElementById(id);
const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };

let chapters = [];
let rows = [];
let stopRequested = false;
let courseUrl = "";
let pendingPromptResolve = null;

/* ------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------ */
const safeName = (s) => {
  if (!s) return "item";
  let out = String(s)
    .replace(/\u200c/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .replace(/[\u200b\u200d-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u061c]/g, "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|[. ]+$/g, "")
    .slice(0, 80)
    .replace(/[. ]+$/g, "");
  if (/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(out)) out = "_" + out;
  return out || "item";
};

const urlForQuality = (url, quality) =>
  url.replace(/\/(\d{3,4})\/([^/]+\.mp4)$/, `/${quality}/$2`);

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function downloadBlob(filename, content, mime = "text/plain") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    return await chrome.downloads.download({ url, filename, conflictAction: "uniquify" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function courseSlug() {
  try {
    const last = new URL(courseUrl).pathname.replace(/\/$/, "").split("/").pop();
    return safeName(last) || "course";
  } catch {
    return "course";
  }
}

function setStatus(row, text, type = "") {
  row.status.textContent = text;
  row.status.className = "video-status" + (type ? " status-" + type : "");
}

function syncAllChecks() {
  document.querySelectorAll(".chapter").forEach((chapterEl) => {
    const chCheck = chapterEl.querySelector(".chapter-check");
    const rowChecks = chapterEl.querySelectorAll(".video-check");
    if (!chCheck || rowChecks.length === 0) return;
    const all = Array.from(rowChecks).every((c) => c.checked);
    const some = Array.from(rowChecks).some((c) => c.checked);
    chCheck.checked = all;
    chCheck.indeterminate = !all && some;
  });
  const all = rows.length > 0 && rows.every((r) => r.box.checked);
  const some = rows.some((r) => r.box.checked);
  $("selectAll").checked = all;
  $("selectAll").indeterminate = !all && some;
}

/* ------------------------------------------------------------------
 * Render
 * ------------------------------------------------------------------ */
function render() {
  const list = $("list");
  list.innerHTML = "";
  rows = [];

  if (!chapters.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📭</div>
        <p>No chapters loaded.</p>
        <p class="empty-hint">Open a Faradars course page and click the extension icon,
           or use <strong>Import chapters.json</strong> below.</p>
      </div>`;
    $("summary").textContent = "Waiting for data…";
    return;
  }

  chapters.forEach((ch, ci) => {
    const chapterIdx = ci + 1;
    const videoSteps = ch.steps.filter((s) => s.isVideo && s.url);

    const chapterEl = document.createElement("section");
    chapterEl.className = "chapter";

    const header = document.createElement("div");
    header.className = "chapter-header";

    const chCheck = Object.assign(document.createElement("input"), {
      type: "checkbox", className: "chapter-check", checked: true,
    });

    const num = document.createElement("span");
    num.className = "chapter-num";
    num.textContent = chapterIdx;

    const title = document.createElement("span");
    title.className = "chapter-title";
    title.setAttribute("dir", "auto");
    title.textContent = ch.title;

    const meta = document.createElement("span");
    meta.className = "chapter-meta";
    meta.textContent = videoSteps.length
      ? `${videoSteps.length} video${videoSteps.length > 1 ? "s" : ""}`
      : "no videos";

    header.append(chCheck, num, title, meta);
    chapterEl.appendChild(header);

    const body = document.createElement("div");
    body.className = "chapter-body";

    let videoIdx = 0;
    const chapterRows = [];

    ch.steps.forEach((step) => {
      if (step.isVideo && step.url) {
        videoIdx++;
        const row = document.createElement("div");
        row.className = "video-row";

        const box = Object.assign(document.createElement("input"), {
          type: "checkbox", className: "video-check", checked: true,
        });
        const numEl = document.createElement("span");
        numEl.className = "video-num";
        numEl.textContent = `${chapterIdx}.${videoIdx}`;
        const titleEl = document.createElement("span");
        titleEl.className = "video-title";
        titleEl.setAttribute("dir", "auto");
        titleEl.textContent = step.title;
        const durEl = document.createElement("span");
        durEl.className = "video-duration";
        durEl.textContent = step.duration || "";
        const qualitySel = document.createElement("select");
        qualitySel.className = "video-quality";
        qualitySel.innerHTML =
          `<option value="">Global (${$("globalQuality").value}p)</option>
           <option value="720">720p</option>
           <option value="480">480p</option>`;
        const status = document.createElement("span");
        status.className = "video-status";
        const cancel = document.createElement("button");
        cancel.className = "video-cancel";
        cancel.textContent = "✕";
        cancel.title = "Cancel this download";
        cancel.style.display = "none";

        const rowObj = {
          chapter: ch, chapterIdx, step, videoIdx,
          box, qualitySel, status, cancel,
          cancelRequested: false, activeDownloadId: null,
        };
        cancel.onclick = () => {
          rowObj.cancelRequested = true;
          if (rowObj.activeDownloadId != null) {
            chrome.downloads.cancel(rowObj.activeDownloadId).catch(() => {});
          }
          setStatus(rowObj, "Cancelling…", "pending");
        };

        box.addEventListener("change", syncAllChecks);

        row.append(box, numEl, titleEl, durEl, qualitySel, status, cancel);
        body.appendChild(row);
        rows.push(rowObj);
        chapterRows.push(rowObj);
      } else {
        const row = document.createElement("div");
        row.className = "video-row row-inactive";
        const icon = document.createElement("span");
        icon.className = "row-icon";
        icon.textContent = step.duration === "درس متنی" ? "📄" : "🧪";
        const titleEl = document.createElement("span");
        titleEl.className = "video-title";
        titleEl.setAttribute("dir", "auto");
        titleEl.textContent = step.title;
        const durEl = document.createElement("span");
        durEl.className = "video-duration";
        durEl.textContent = step.duration || "";
        row.append(icon, titleEl, durEl);
        body.appendChild(row);
      }
    });

    chCheck.onchange = () => {
      chapterRows.forEach((r) => { r.box.checked = chCheck.checked; });
      syncAllChecks();
    };

    chapterEl.appendChild(body);
    list.appendChild(chapterEl);
  });

  $("summary").textContent = `${rows.length} video(s) in ${chapters.length} chapter(s)`;
  syncAllChecks();
}

/* ------------------------------------------------------------------
 * File status + persistent record
 * ------------------------------------------------------------------ */
const recordKey = (cu, relPath) => `${cu || "unknown"}::${relPath}`;

async function tryVerifyOnDisk(fullPath) {
  if (!fullPath) return null;
  try {
    const url = "file:///" + fullPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const r = await fetch(url, { method: "HEAD", cache: "no-store" });
    return r.ok;
  } catch {
    return null;
  }
}

function chromePathMatches(chromePath, dir, file) {
  const normalized = chromePath.replace(/\\/g, "/");
  return normalized.endsWith(`/${dir}/${file}`);
}

async function checkFileStatus(dir, file, relPath, fullPath) {
  const fileRe = escapeRegex(file) + "$";

  const present = await chrome.downloads.search({
    filenameRegex: fileRe, state: "complete", exists: true, limit: 30,
  });
  if (present.some((h) => chromePathMatches(h.filename, dir, file))) {
    return { status: "exists", source: "chrome" };
  }

  const past = await chrome.downloads.search({
    filenameRegex: fileRe, state: "complete", limit: 30,
  });
  if (past.some((h) => chromePathMatches(h.filename, dir, file))) {
    return { status: "missing", source: "chrome" };
  }

  const { dlRecords = {} } = await chrome.storage.local.get({ dlRecords: {} });
  const rec = dlRecords[recordKey(courseUrl, relPath)];
  if (rec) {
    const verified = await tryVerifyOnDisk(rec.fullPath);
    if (verified === true)  return { status: "exists",  source: "record+disk" };
    if (verified === false) return { status: "missing", source: "record+disk" };
    return { status: "unknown", source: "record" };
  }

  return { status: "not_downloaded" };
}

async function recordDownload(relPath, fullPath) {
  const { dlRecords = {} } = await chrome.storage.local.get({ dlRecords: {} });
  dlRecords[recordKey(courseUrl, relPath)] = { fullPath, timestamp: Date.now() };
  await chrome.storage.local.set({ dlRecords });
}

/* ------------------------------------------------------------------
 * Prompt dialog
 * ------------------------------------------------------------------ */
function askPrompt(title, message, options) {
  return new Promise((resolve) => {
    pendingPromptResolve = resolve;
    $("promptTitle").textContent = title;
    $("promptMessage").textContent = message;
    const actions = $("promptActions");
    actions.innerHTML = "";
    options.forEach((opt, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn " + (i === 0 ? "btn-primary" : "btn-outline");
      btn.textContent = opt.label;
      btn.onclick = () => {
        pendingPromptResolve = null;
        try { $("promptDialog").close(); } catch {}
        resolve(opt.value);
      };
      actions.appendChild(btn);
    });
    $("promptDialog").showModal();
  });
}

/* ------------------------------------------------------------------
 * downloadOrResume
 * ------------------------------------------------------------------ */
async function downloadOrResume(options, onProgress, row) {
  let id;
  try {
    id = await chrome.downloads.download({ conflictAction: "uniquify", ...options });
  } catch (e) {
    throw new Error(`Rejected filename "${options.filename}": ${e.message}`);
  }
  if (row) row.activeDownloadId = id;

  for (;;) {
    if (row?.cancelRequested) {
      try { await chrome.downloads.cancel(id); } catch {}
      try { await chrome.downloads.removeFile(id); } catch {}
      try { await chrome.downloads.erase({ id }); } catch {}
      const err = new Error("Cancelled");
      err.terminal = true;
      throw err;
    }

    const [item] = await chrome.downloads.search({ id });
    if (!item) throw new Error("Download was removed");

    if (item.state === "complete") return item;

    if (item.state === "interrupted") {
      if (item.error === "USER_CANCELED" || item.error === "USER_SHUTDOWN") {
        const err = new Error(`Interrupted: ${item.error}`);
        err.terminal = true;
        err.downloadId = id;
        throw err;
      }
      if (item.canResume) {
        try {
          await chrome.downloads.resume(id);
          continue;
        } catch {}
      }
      const err = new Error(`Interrupted: ${item.error}`);
      err.downloadId = id;
      err.canResume = !!item.canResume;
      throw err;
    }

    if (item.totalBytes > 0) {
      onProgress?.(Math.floor((100 * item.bytesReceived) / item.totalBytes), id);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

/* ------------------------------------------------------------------
 * processRow
 * ------------------------------------------------------------------ */
async function processRow(row) {
  const quality = row.qualitySel.value || $("globalQuality").value;
  const url = urlForQuality(row.step.url, quality);

  const slug       = courseSlug();
  const chapterDir = `${row.chapterIdx}-${safeName(row.chapter.title)}`;
  const file       = `${row.chapterIdx}.${row.videoIdx}-${safeName(row.step.title)}.mp4`;
  const dir        = `Faradars/${slug}/${chapterDir}`;
  const relPath    = `${dir}/${file}`;

  const base = ($("baseFolder").value.trim() || "").replace(/\\+$/, "");
  const fullPath = base
    ? `${base}\\Faradars\\${slug}\\${chapterDir}\\${file}`.replace(/\//g, "\\")
    : "";

  const chk = await checkFileStatus(dir, file, relPath, fullPath);

  if (chk.status === "exists") {
    setStatus(row, `Already downloaded (${chk.source})`, "done");
    return;
  }

  if (chk.status === "missing") {
    const choice = await askPrompt(
      "File missing on disk",
      `"${file}" was previously downloaded but is no longer on disk (${chk.source}). What do you want to do?`,
      [{ label: "↻ Download again", value: "redownload" },
       { label: "Skip",             value: "skip" }]
    );
    if (choice === "skip") {
      setStatus(row, "Skipped (missing on disk)", "skipped");
      return;
    }
  } else if (chk.status === "unknown") {
    const choice = await askPrompt(
      "File can't be verified",
      `"${file}" was previously downloaded, but its presence on disk could not be confirmed. What do you want to do?`,
      [{ label: "Download again", value: "redownload" },
       { label: "Skip (assume present)", value: "skip" }]
    );
    if (choice === "skip") {
      setStatus(row, "Skipped (unverified)", "skipped");
      return;
    }
  }

  row.cancelRequested = false;
  row.activeDownloadId = null;
  row.cancel.style.display = "";

  const retryEnabled = $("retryEnabled").checked;
  const maxAttempts  = retryEnabled
    ? Math.max(1, parseInt($("maxRetries").value, 10) || 1)
    : 1;

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (stopRequested || row.cancelRequested) {
        setStatus(row, "Stopped", "pending");
        return;
      }

      try {
        setStatus(
          row,
          attempt === 1 ? "Downloading…" : `Retry ${attempt}/${maxAttempts}…`,
          "downloading"
        );

        const item = await downloadOrResume(
          { url, filename: relPath },
          (pct) => setStatus(row, `${pct}%`, "downloading"),
          row
        );

        if (item.mime === "text/html") {
          await chrome.downloads.removeFile(item.id);
          await chrome.downloads.erase({ id: item.id });
          throw new Error("Got HTML — not logged in?");
        }

        setStatus(row, "Done ✓", "done");
        await recordDownload(relPath, fullPath);
        return;

      } catch (e) {
        if (e.downloadId) {
          try { await chrome.downloads.removeFile(e.downloadId); } catch {}
          try { await chrome.downloads.erase({ id: e.downloadId }); } catch {}
        }

        if (e.terminal) {
          if (row.cancelRequested) setStatus(row, "Cancelled", "pending");
          else setStatus(row, e.message, "error");
          return;
        }
        if (row.cancelRequested || stopRequested) {
          setStatus(row, "Stopped", "pending");
          return;
        }
        if (attempt === maxAttempts) {
          setStatus(row, e.message, "error");
          return;
        }

        const wait = 1000 * attempt;
        const start = Date.now();
        while (Date.now() - start < wait) {
          if (row.cancelRequested || stopRequested) {
            setStatus(row, "Stopped", "pending");
            return;
          }
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }
  } finally {
    row.cancel.style.display = "none";
    row.activeDownloadId = null;
  }
}

/* ------------------------------------------------------------------
 * Main loop
 * ------------------------------------------------------------------ */
$("start").onclick = async () => {
  stopRequested = false;
  $("start").disabled = true;
  $("stop").disabled = false;

  const selected = rows.filter((r) => r.box.checked);
  const total = selected.length;
  let done = 0;

  $("progressLabel").textContent = total ? `0 / ${total}` : "idle";

  for (const row of selected) {
    if (stopRequested) break;
    try {
      await processRow(row);
      row.box.checked = false;
    } catch {}
    done++;
    $("progressFill").style.width = total ? `${(100 * done) / total}%` : "0%";
    $("progressLabel").textContent = `${done} / ${total}`;
    syncAllChecks();
  }

  $("start").disabled = false;
  $("stop").disabled = true;
  pendingPromptResolve = null;
};

$("stop").onclick = () => {
  stopRequested = true;
  $("stop").disabled = true;
  if (pendingPromptResolve) {
    const r = pendingPromptResolve;
    pendingPromptResolve = null;
    try { $("promptDialog").close(); } catch {}
    r("skip");
  }
};

/* ------------------------------------------------------------------
 * UI controls
 * ------------------------------------------------------------------ */
$("globalQuality").onchange = () => {
  const v = $("globalQuality").value;
  $("globalBadge").textContent = `${v}p`;
  rows.forEach((r) => {
    const opt = r.qualitySel.querySelector('option[value=""]');
    if (opt) opt.textContent = `Global (${v}p)`;
  });
};

$("selectAll").onchange = () => {
  const checked = $("selectAll").checked;
  rows.forEach((r) => { r.box.checked = checked; });
  document.querySelectorAll(".chapter-check").forEach((cb) => {
    cb.checked = checked;
    cb.indeterminate = false;
  });
};

$("retryEnabled").onchange = () => {
  $("maxRetries").disabled = !$("retryEnabled").checked;
};
$("maxRetries").disabled = !$("retryEnabled").checked;

$("advancedToggle").onclick = () => {
  const expanded = $("advancedToggle").getAttribute("aria-expanded") === "true";
  $("advancedToggle").setAttribute("aria-expanded", String(!expanded));
  $("advancedBody").hidden = expanded;
};

/* ------------------------------------------------------------------
 * Export builders
 * ------------------------------------------------------------------ */
function buildIdmBat() {
  const idmPath = $("idmPath").value.trim()
    || "C:\\Program Files (x86)\\Internet Download Manager\\IDMan.exe";
  const base = ($("baseFolder").value.trim() || "C:\\Users\\%USERNAME%\\Downloads")
    .replace(/\\+$/, "");
  const slug = courseSlug();

  const selected = rows.filter((r) => r.box.checked);
  if (!selected.length) return { content: "echo No files selected.", count: 0 };

  // Escape CMD metacharacters so URLs and Persian titles survive intact.
  //   % → %%   (variable expansion)
  //   ^ → ^^   (escape character)
  //   & → ^&   (command separator)
  //   | → ^|   (pipe)
  //   < → ^<   (redirection)
  //   > → ^>   (redirection)
  const esc = (s) => String(s)
    .replace(/%/g, "%%")
    .replace(/\^/g, "^^")
    .replace(/&/g, "^&")
    .replace(/\|/g, "^|")
    .replace(/</g, "^<")
    .replace(/>/g, "^>");

  const lines = [
    "@echo off",
    "chcp 65001 >nul",                      // UTF-8 so Persian titles render correctly
    "title Faradars Downloader — IDM Queue",
    "setlocal",
  ];

  for (const row of selected) {
    const quality    = row.qualitySel.value || $("globalQuality").value;
    const url        = urlForQuality(row.step.url, quality);
    const chapterDir = `${row.chapterIdx}-${safeName(row.chapter.title)}`;
    const file       = `${row.chapterIdx}.${row.videoIdx}-${safeName(row.step.title)}.mp4`;
    const fullPath   = `${base}\\Faradars\\${slug}\\${chapterDir}`.replace(/\//g, "\\");

    lines.push(
      `"${idmPath}" /d "${esc(url)}" /p "${esc(fullPath)}" /f "${esc(file)}" /n /a`
    );
  }

  lines.push(`start "" "${idmPath}"`);     // open IDM so the user can review
  lines.push("endlocal");
  lines.push("echo.");
  lines.push("echo Done. IDM is open with the files queued in the main download queue.");
  lines.push("echo Press Start Queue when ready. To keep them separate, create a new queue in IDM first.");
  lines.push("pause");
  return { content: lines.join("\r\n"), count: selected.length };
}

function encSeg(s) {
  // Percent-encode a single path segment. encodeURIComponent is close,
  // but leaves a few characters (like ') that break file:// URLs on Windows.
  return encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function buildIndexHtml() {
  const lines = [
    "<!doctype html>",
    '<html lang="fa"><head><meta charset="utf-8"><title>Course Index</title>',
    "<style>body{font-family:system-ui,Tahoma;max-width:900px;margin:20px auto;padding:0 16px}" +
    "h1{margin-bottom:24px}h2{margin-top:28px;font-size:1.1em;border-bottom:1px solid #ddd;padding-bottom:6px}" +
    "ul{padding-left:22px;list-style:none}li{margin:6px 0}a{text-decoration:none;color:#4f46e5}" +
    "a:hover{text-decoration:underline}.n{display:inline-block;min-width:36px;color:#888;font-family:monospace;font-size:.85em}</style>",
    "</head><body>",
    "<h1>Course Index</h1>",
  ];

  chapters.forEach((ch, ci) => {
    const chapterIdx = ci + 1;
    lines.push(`<h2>${chapterIdx}. ${ch.title}</h2>`);
    lines.push("<ul>");
    let videoIdx = 0;
    ch.steps.forEach((step) => {
      if (step.isVideo && step.url) {
        videoIdx++;
        const dir  = `${chapterIdx}-${safeName(ch.title)}`;
        const file = `${chapterIdx}.${videoIdx}-${safeName(step.title)}.mp4`;

        // Relative, segment-by-segment encoded.
        //   "1-چکیده/1.1-چکیده.mp4"   →   "1-%DA%86%DA%A9%DB%8C%D8%AF%D9%87/1.1-%DA%86..."
        const href = `${encSeg(dir)}/${encSeg(file)}`;

        lines.push(
          `<li><a href="${href}"><span class="n">${chapterIdx}.${videoIdx}</span> ${step.title}</a></li>`
        );
      }
    });
    lines.push("</ul>");
  });

  lines.push("</body></html>");
  return lines.join("\n");
}

/* ------------------------------------------------------------------
 * Export / import handlers
 * ------------------------------------------------------------------ */
on("exportIdm", "click", async () => {
  const { content, count } = buildIdmBat();
  await downloadBlob(`Faradars/${courseSlug()}/idm-download.bat`, content, "application/bat");
  $("exportStatus").textContent = count
    ? `IDM batch exported (${count} file(s)). Run it — IDM will open with the queue ready.`
    : "No files selected — nothing to export.";
});

on("exportIndex", "click", async () => {
  await downloadBlob(`Faradars/${courseSlug()}/index.html`, buildIndexHtml(), "text/html");
  $("exportStatus").textContent = `index.html exported to Faradars/${courseSlug()}/.`;
});

on("exportJson", "click", async () => {
  await downloadBlob(
    `Faradars/${courseSlug()}/chapters.json`,
    JSON.stringify({ chapters, courseUrl }, null, 2),
    "application/json"
  );
  $("exportStatus").textContent = "chapters.json exported.";
});

on("importJson", "click", () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    const f = input.files[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      let data, cu;
      if (Array.isArray(parsed)) {
        data = parsed;
        cu = courseUrl;
      } else if (parsed && Array.isArray(parsed.chapters)) {
        data = parsed.chapters;
        cu = parsed.courseUrl || courseUrl;
      } else {
        throw new Error("unrecognized JSON format");
      }
      if (!data.length) throw new Error("empty chapter list");
      for (const ch of data) {
        if (typeof ch.title !== "string" || !Array.isArray(ch.steps)) {
          throw new Error("invalid chapter structure");
        }
      }
      chapters = data;
      courseUrl = cu || "";
      await chrome.storage.local.set({ chapters, courseUrl });
      render();
      updateCourseBadge();
      $("exportStatus").textContent = `Loaded ${data.length} chapter(s) from "${f.name}".`;
    } catch (e) {
      $("exportStatus").textContent = `Import failed: ${e.message}`;
    }
  };
  input.click();
});

/* ------------------------------------------------------------------
 * Badge
 * ------------------------------------------------------------------ */
function updateCourseBadge() {
  const badge = $("courseBadge");
  if (!courseUrl) { badge.textContent = ""; return; }
  try {
    const slug = new URL(courseUrl).pathname.replace(/\/$/, "").split("/").pop();
    badge.textContent = slug;
    badge.title = courseUrl;
  } catch {
    badge.textContent = courseUrl;
  }
}

/* ------------------------------------------------------------------
 * Boot
 * ------------------------------------------------------------------ */
chrome.storage.local.get({ chapters: [], courseUrl: "" })
  .then(({ chapters: ch, courseUrl: cu }) => {
    chapters  = Array.isArray(ch) ? ch : [];
    courseUrl = cu || "";
    updateCourseBadge();
    $("globalBadge").textContent = `${$("globalQuality").value}p`;
    render();
  });