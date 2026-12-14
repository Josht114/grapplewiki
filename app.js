(function () {
  "use strict";

  let BASE; // loaded from the server: { positions, techniques, concepts, layout, aliases, wanted }
  const OLD_EDITS_KEY = "grapplewiki.edits.v1";   // from before pages were files
  const OLD_CUSTOM_KEY = "grapplewiki.custom.v1";
  const app = document.getElementById("app");
  const KIND_DIR = { position: "positions", technique: "techniques", concept: "concepts" };

  const COLS = [
    { key: "sub", label: "Subs" },
    { key: "transition", label: "Transitions" }
  ];
  const TYPES = ["submission", "takedown", "pass", "sweep", "escape", "transition", "back take"];
  // Page file values: learnt (bright green: the user has learnt the move), complete (green: reviewed),
  // review (orange: done, not reviewed yet), draft (red: not finished).
  const STATUS_LABEL = { learnt: "Learnt", complete: "Reviewed", review: "Needs work", draft: "Draft" };
  // Whether a technique works in the gi, no-gi or both. Missing means both.
  const ATTIRE_LABEL = { both: "Gi & no-gi", gi: "Gi only", "no-gi": "No-gi only" };
  const attireOf = t => (ATTIRE_LABEL[t.attire] ? t.attire : "both");
  const attireTag = t => attireOf(t) === "both" ? "" : ` <span class="attire attire-${attireOf(t)}" title="${ATTIRE_LABEL[attireOf(t)]}">${attireOf(t) === "gi" ? "Gi" : "No-gi"}</span>`;
  // Colours techniques green / orange / red by status on the home tables. Set to false to hide.
  const SHOW_STATUS_COLOURS = true;
  document.body.classList.toggle("status-colours", SHOW_STATUS_COLOURS);
  let ALIASES = {};
  const A = id => (id && ALIASES[id]) || id;

  // ---------- server ----------
  async function apiCall(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `Server returned ${res.status}`), { status: res.status, data });
    return data;
  }
  async function loadWiki() {
    BASE = await apiCall("GET", "/api/wiki");
    ALIASES = BASE.aliases || {};
    BASE.wanted = BASE.wanted || [];
    buildIndex();
  }
  // replace / add / remove one page in BASE without reloading everything
  function storePage(kind, page, removeId) {
    const list = BASE[KIND_DIR[kind]];
    const i = list.findIndex(p => p.id === (removeId || page.id));
    if (removeId) { if (i >= 0) list.splice(i, 1); }
    else if (i >= 0) list[i] = page; else list.push(page);
    buildIndex();
  }

  // ---------- data index ----------
  let pages, positions, techniques, concepts, placements;
  const byOrder = (a, b) => ((a.order ?? 1e9) - (b.order ?? 1e9)) || a.name.localeCompare(b.name);
  function buildIndex() {
    pages = new Map();
    positions = BASE.positions.map(p => Object.assign({ kind: "position" }, p));
    techniques = BASE.techniques.map(t => Object.assign({ kind: "technique" }, t)).sort(byOrder);
    concepts = BASE.concepts.map(c => Object.assign({ kind: "concept" }, c)).sort(byOrder);
    positions.concat(techniques, concepts).forEach(p => {
      if (p.kind === "technique" && !STATUS_LABEL[p.status]) p.status = "draft";
      p.name = p.name || p.id;
      pages.set(p.id, p);
    });
    // where each position appears on the home grid
    placements = {};
    BASE.layout.concat(BASE.simpleLayout || []).forEach(sec => sec.groups.forEach(g => g.positions.forEach(pid => {
      (placements[pid] = placements[pid] || []).push({ cat: sec.cat, group: g.group });
    })));
  }

  // ---------- helpers ----------
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const href = p => "#/" + ({ position: "p", concept: "c" }[p.kind] || "t") + "/" + p.id;
  const link = (id, cls) => {
    const p = pages.get(id);
    return p ? `<a class="${cls || ""}" href="${href(p)}">${esc(p.name)}</a>` : `<span class="muted">${esc(id)}</span>`;
  };
  const techsFrom = (pid, col) => techniques.filter(t => t.from === pid && (!col || t.col === col));
  const findByName = name => {
    const n = name.trim().toLowerCase();
    for (const p of pages.values()) if (p.name.toLowerCase() === n || p.id === slug(n)) return p;
    return null;
  };
  const allWanted = () => BASE.wanted.flatMap(s => s.items).filter(n => !findByName(n));

  // [[Page name]] -> link (red link to create if missing). Input is already escaped.
  function wikiInline(raw) {
    return esc(raw).replace(/\[\[([^\]]+)\]\]/g, (m, name) => {
      const plain = name.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');
      const p = findByName(plain);
      return p ? `<a href="${href(p)}">${name}</a>` : `<a class="redlink" href="#/new?name=${encodeURIComponent(plain)}">${name}</a>`;
    });
  }
  function wikiText(raw) {
    return wikiInline(raw).split(/\n{2,}/).map(par => `<p>${par.replace(/\n/g, "<br>")}</p>`).join("");
  }
  function safeUrl(u) {
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch (e) { return null; }
  }
  // Each page's photos have a folder named after the page: images/Top/<Position>/ or images/Bottom/<Position>/
  // (the name without "Top"/"Bottom") for a position, images/<Name>/ for a neutral position (Standing, 50-50),
  // <position's folder>/<Move name>/ for a move (under the position it starts from), images/Concepts/<Name>/ for
  // a concept. Same rule as folderOf() in image-folders.js, which moves the folders when pages change.
  const folderName = name => String(name).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
  function positionFolder(pos) {
    const side = pos.side === "top" ? "Top" : pos.side === "bottom" ? "Bottom" : null;
    if (!side) return folderName(pos.name);
    let rest = String(pos.name).replace(new RegExp("^" + side + "\\s+", "i"), "");
    rest = rest.charAt(0).toUpperCase() + rest.slice(1);
    return side + "/" + folderName(rest);
  }
  function imageFolder(p) {
    if (p.kind === "concept") return "images/Concepts/" + folderName(p.name);
    if (p.kind === "position") return "images/" + positionFolder(p);
    const from = pages.get(p.from);
    return "images/" + (from ? positionFolder(from) : folderName(p.from || "Other")) + "/" + folderName(p.name);
  }
  // Your own photos live in the project's images/ folder and are written as "images/<file>" (same rule as pagefile.js).
  const LOCAL_IMAGE_RE = /^images\/(?:[A-Za-z0-9_-](?:[A-Za-z0-9._-]|%2[06789C])*\/)*[A-Za-z0-9_-](?:[A-Za-z0-9._-]|%2[06789C])*\.(?:jpe?g|png|gif|webp|avif)$/i;
  // Image lines look like "![Caption](https://...)" or "![Caption](images/file.jpg)"; a bare URL or path also works.
  // "![Caption](needed)" is a placeholder for a photo the user still has to find: drawn as an empty "Photo needed" box.
  function imageList(lines) {
    return (lines || []).map(l => {
      const m = String(l).match(/^!\[(.*)\]\((\S+?)\)$/); // the caption may hold [[Page]] links
      const raw = m ? m[2] : String(l).trim();
      const caption = m ? m[1].replace(/\[\[([^\]]*)\]\]/g, "$1").trim() : ""; // shown as plain text
      if (m && raw === "needed") return { needed: true, caption };
      const src = LOCAL_IMAGE_RE.test(raw) ? raw : safeUrl(raw);
      return src ? { src, caption } : null;
    }).filter(Boolean);
  }
  function youtubeId(u) {
    const m = String(u || "").match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
  }

  // ---------- views ----------
  // All the home tables (full, simplified and your game) are built here from the same technique data,
  // so only the list of positions differs between them. `only` (a Set of technique ids) keeps just those
  // moves and drops positions left with none: the "Your game" view.
  function gridTable(layout, inGame, only) {
    let rows = "";
    layout.forEach(sec => {
      const groupBlocks = sec.groups.filter(g => g.positions.length).map(g => {
        const blocks = g.positions.filter(pid => pages.has(pid)).map(pid => {
          const cols = COLS.map(c => techsFrom(pid, c.key).filter(t => !only || only.has(t.id)));
          const n = Math.max(1, ...cols.map(c => c.length));
          return { pid, cols, n, span: n + 1 };
        }).filter(b => !only || b.cols.some(c => c.length));
        return { g, blocks, span: blocks.reduce((a, b) => a + b.span, 0) };
      }).filter(gb => gb.blocks.length);
      const catSpan = groupBlocks.reduce((a, b) => a + b.span, 0);
      let firstOfCat = true;
      groupBlocks.forEach(gb => {
        let firstOfGroup = true;
        gb.blocks.forEach(b => {
          const pairStart = !firstOfGroup && b.pid.startsWith("top-") && sec.cat === "neutral";
          rows += `<tr class="pos-row${firstOfGroup ? " group-start" : ""}${firstOfCat ? " cat-start" : ""}${pairStart ? " pair-start" : ""}">`;
          if (firstOfCat) rows += `<th rowspan="${catSpan}" class="cat cat-${sec.cat}"><span>${esc(sec.cat)}</span></th>`;
          if (firstOfGroup) rows += `<th rowspan="${gb.span}" class="grp grp-${slug(gb.g.group)}"><span>${esc(gb.g.group)}</span></th>`;
          rows += `<td colspan="${COLS.length}" class="pos">${link(b.pid)}</td></tr>`;
          firstOfCat = false; firstOfGroup = false;
          for (let i = 0; i < b.n; i++) {
            rows += "<tr>";
            b.cols.forEach(col => {
              const t = col[i];
              rows += t ? `<td class="tech st-${t.status}${inGame.has(t.id) ? " in-game" : ""}"${inGame.has(t.id) ? ` title="In your core game"` : ""}>${link(t.id)}${attireTag(t)}</td>` : `<td class="tech"></td>`;
            });
            rows += "</tr>";
          }
        });
      });
    });
    return `
        <table class="grid">
          <thead><tr><th class="cat-h"></th><th class="grp-h"></th>
            <th class="h-sub">Subs</th><th class="h-transition">Transitions</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>`;
  }

  const VIEW_KEY = "grapplewiki.homeView";
  function homeView() {
    try { const v = localStorage.getItem(VIEW_KEY); return v === "full" || v === "game" ? v : "simple"; } catch (e) { return "simple"; }
  }
  function setHomeView(v) {
    try { localStorage.setItem(VIEW_KEY, v); } catch (e) { /* not saved; still switches */ }
    document.querySelectorAll("[data-grid]").forEach(el => { el.hidden = el.dataset.grid !== v; });
    document.querySelectorAll(".viewtoggle button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
    document.querySelectorAll(".stats-table [data-stat]").forEach(el => el.classList.toggle("on", el.dataset.stat === v));
  }

  const CORE_MARK_KEY = "grapplewiki.markCoreGame";
  const markCore = () => { try { return localStorage.getItem(CORE_MARK_KEY) !== "off"; } catch (e) { return true; } };
  function setMarkCore(on) {
    try { localStorage.setItem(CORE_MARK_KEY, on ? "on" : "off"); } catch (e) { /* not saved; still switches */ }
    document.querySelectorAll(".grid-wrap").forEach(el => el.classList.toggle("mark-core", on));
  }

  function viewHome() {
    const view = homeView();
    const inGame = coreGameIds(), mark = markCore();
    // stats for each of the three home tables, in the same order as the table toggle
    const layoutIds = L => new Set((L || []).flatMap(s => s.groups.flatMap(g => g.positions)).filter(id => pages.has(id)));
    const statsFor = (posIds, techs) => ({ pos: posIds.size, tech: techs.length,
      complete: techs.filter(t => t.status === "complete").length, learnt: techs.filter(t => t.status === "learnt").length });
    const tableStats = L => { const ids = layoutIds(L); return statsFor(ids, techniques.filter(t => ids.has(t.from))); };
    const gameTechs = techniques.filter(t => inGame.has(t.id));
    const stats = [
      ["simple", "Simplified", tableStats(BASE.simpleLayout)],
      ["full", "Full", tableStats(BASE.layout)],
      ["game", "Your game", statsFor(new Set(gameTechs.map(t => t.from)), gameTechs)]
    ];
    const wanted = allWanted().length;
    return `
      <section class="hero">
        <h1>GrappleWiki</h1>
        <p>A map of Brazilian jiu-jitsu, organised by position. Every position links to its submissions and transitions, and every technique page shows how to defend it.</p>
        <table class="stats-table">
          <thead><tr><th></th>${stats.map(([v, label]) => `<th scope="col" data-stat="${v}"${v === view ? ' class="on"' : ""}><button type="button" data-view="${v}" title="Show the ${esc(label)} table">${esc(label)}</button></th>`).join("")}</tr></thead>
          <tbody>${[["pos", "positions"], ["tech", "techniques"], ["complete", "complete"], ["learnt", "learnt"]].map(([k, label]) => `
            <tr><th scope="row">${label}</th>${stats.map(([v, , s]) => `<td data-stat="${v}"${v === view ? ' class="on"' : ""}>${s[k]}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
        <div class="stats"><a href="#/wanted"><b>${wanted}</b> wanted pages</a></div>
      </section>
      <div class="legend">
        <span><i class="sw st-learnt"></i>${STATUS_LABEL.learnt}</span>
        <span><i class="sw st-complete"></i>${STATUS_LABEL.complete}</span>
        <span><i class="sw st-review"></i>${STATUS_LABEL.review}</span>
        <span><i class="sw st-draft"></i>${STATUS_LABEL.draft}</span>
      </div>
      <div class="viewtoggle" role="group" aria-label="Table view">
        <button type="button" data-view="simple" aria-pressed="${view === "simple"}">Simplified</button>
        <button type="button" data-view="full" aria-pressed="${view === "full"}">Full</button>
        <button type="button" data-view="game" aria-pressed="${view === "game"}" title="Only the moves in your game">Your game</button>
      </div>
      <label class="core-mark"><input type="checkbox" id="markCore"${mark ? " checked" : ""}> Highlight my <a href="#/core-game">core game</a> <span class="core-mark-sw" aria-hidden="true">★</span> <span class="muted">(${inGame.size} ${inGame.size === 1 ? "move" : "moves"})</span></label>
      <div class="grid-wrap${mark ? " mark-core" : ""}" data-grid="simple"${view === "simple" ? "" : " hidden"}>${gridTable(BASE.simpleLayout || [], inGame)}</div>
      <div class="grid-wrap${mark ? " mark-core" : ""}" data-grid="full"${view === "full" ? "" : " hidden"}>${gridTable(BASE.layout, inGame)}</div>
      <div class="grid-wrap" data-grid="game"${view === "game" ? "" : " hidden"}>${inGame.size
        ? gridTable(BASE.simpleLayout || [], new Set(), inGame)
        : `<p class="muted">You haven't picked any moves yet. Build your game on the <a href="#/core-game">Game picker</a> page.</p>`}</div>
      <section class="concepts">
        <h2>Concepts</h2>
        <div class="chips">${concepts.map(c => link(c.id, "chip")).join("")}</div>
      </section>`;
  }

  function breadcrumbs(p) {
    const pid = p.kind === "position" ? p.id : p.from;
    const pl = (placements[pid] || [])[0];
    const parts = [`<a href="#/">Home</a>`];
    if (p.kind === "concept") parts.push(`<span>Concepts</span>`);
    if (pl) parts.push(`<span class="pill cat-${pl.cat}">${esc(pl.cat)}</span>`, `<span class="pill grp-${slug(pl.group)}">${esc(pl.group)}</span>`);
    if (p.kind === "technique" && p.from) parts.push(link(p.from));
    return `<div class="crumbs">${parts.join('<span class="sep">›</span>')}</div>`;
  }

  // How to stop this technique: lives on the technique's own page
  function defenseBlock(t) {
    const steps = t.defenseSteps || [];
    if (!t.defense && !steps.length) {
      return `<h2>Defense</h2><p class="muted">No defense written yet. <a href="#/edit/${t.id}">Add one</a>.</p>`;
    }
    return `<h2>Defense</h2><div class="defense">${t.defense ? wikiText(t.defense) : ""}${steps.length
      ? `<ol class="steps">${steps.map(x => `<li>${wikiInline(x)}</li>`).join("")}</ol>` : ""}</div>`;
  }

  // "### Heading" lines, "- bullet" lines, "1. numbered" lines and plain paragraphs; **bold** and [[links]] work inside them
  function breakdownHtml(raw) {
    const inline = s => wikiInline(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    let html = "", list = "";
    const close = () => { if (list) { html += `</${list}>`; list = ""; } };
    const open = tag => { if (list !== tag) { close(); html += `<${tag}>`; list = tag; } };
    String(raw).split("\n").map(l => l.trim()).forEach(l => {
      if (!l) { close(); return; }
      if (l.startsWith("### ")) { close(); html += `<h3>${inline(l.slice(4))}</h3>`; }
      else if (/^[-*] /.test(l)) { open("ul"); html += `<li>${inline(l.slice(2))}</li>`; }
      else if (/^\d+[.)] /.test(l)) { open("ol"); html += `<li>${inline(l.replace(/^\d+[.)] /, ""))}</li>`; }
      else { close(); html += `<p>${inline(l)}</p>`; }
    });
    close();
    return html;
  }

  function contentBlock(p) {
    let html = "";
    if (p.summary) html += `<p class="lead">${esc(p.summary)}</p>`;
    else html += `<div class="stub-box">This page is a stub. <a href="#/edit/${p.id}">Add a description</a>.</div>`;
    if (p.steps && p.steps.length) html += `<h2>${p.kind === "technique" ? "Key steps" : "Key points"}</h2><ol class="steps">${p.steps.map(s => `<li>${wikiInline(s)}</li>`).join("")}</ol>`;
    if (p.principles) html += `<h2>Principles</h2><div class="breakdown principles">${breakdownHtml(p.principles)}</div>`;
    if (p.breakdown) html += `<h2>Detailed breakdown</h2><div class="breakdown">${breakdownHtml(p.breakdown)}</div>`;
    if (p.kind === "technique") html += defenseBlock(p);
    const imgs = imageList(p.images);
    if (imgs.length) html += `<h2>Images</h2><div class="gallery">${imgs.map(im => im.needed
      ? `<figure class="needed"><div class="photo-needed" title="Save the photo in ${esc(imageFolder(p))}/ and replace (needed) with its path in the Images section"><span aria-hidden="true">📷</span>Photo needed</div>${im.caption ? `<figcaption>${wikiInline(im.caption)}</figcaption>` : ""}</figure>`
      : `<figure><a href="${esc(im.src)}" target="_blank" rel="noopener"><img src="${esc(im.src)}" alt="${esc(im.caption || p.name)}" loading="lazy" referrerpolicy="no-referrer"></a>${im.caption ? `<figcaption>${wikiInline(im.caption)}</figcaption>` : ""}</figure>`).join("")}</div>`;
    // one video URL per line: YouTube links embed, other links are listed
    const vids = String(p.video || "").split(/\s+/).filter(Boolean);
    const vidHtml = vids.map((u, i) => {
      const yt = youtubeId(u);
      if (yt) return `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${yt}" title="Video ${i + 1}" allowfullscreen loading="lazy"></iframe></div>`;
      return safeUrl(u) ? `<p><a href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${esc(u)}</a></p>` : "";
    }).join("");
    if (vidHtml) html += `<h2>${vids.length > 1 ? "Videos" : "Video"}</h2>${vidHtml}`;
    if (p.notes) html += `<h2>Notes</h2><div class="notes">${wikiText(p.notes)}</div>`;
    return html;
  }

  function viewPosition(p) {
    const cols = COLS.map(c => {
      const list = techsFrom(p.id, c.key);
      return `<div class="colcard col-${c.key}"><h3>${c.label}</h3>${list.length
        ? `<ul>${list.map(t => `<li><span class="dot st-${t.status}"></span>${link(t.id)}${t.to ? ` <span class="muted">→ ${link(t.to, "muted")}</span>` : ""}</li>`).join("")}</ul>`
        : `<p class="muted empty">None yet. <a href="#/new?from=${p.id}&col=${c.key}">Add one</a></p>`}</div>`;
    }).join("");
    const arriving = techniques.filter(t => t.to === p.id);
    // the opponent's attacks from the other side of this position; each page has its own Defense section
    const threats = p.counterpart ? techsFrom(p.counterpart) : [];
    return `
      ${breadcrumbs(p)}
      <article class="page">
        <div class="titlebar">
          <h1>${esc(p.name)}</h1>
          <div class="actions"><a class="btn" href="#/edit/${p.id}">Edit</a></div>
        </div>
        <div class="meta">
          <span class="badge side-${p.side}">${esc(p.side)}</span>
          ${p.counterpart ? `<span>Other side: ${link(p.counterpart)}</span>` : ""}
        </div>
        ${contentBlock(p)}
        <h2>Techniques from here</h2>
        <div class="cols">${cols}</div>
        ${threats.length ? `<h2>Attacks to defend here</h2>
          <p class="muted">What the opponent can do from ${link(p.counterpart, "muted")}. Each page includes its defense.</p>
          <ul class="arrive">${threats.map(t => `<li>${link(t.id)} <span class="muted">${t.col === "sub" ? "submission" : "→ " + (t.to ? link(t.to, "muted") : "")}</span></li>`).join("")}</ul>` : ""}
        ${arriving.length ? `<h2>Ways to get here</h2><ul class="arrive">${arriving.map(t => `<li>${link(t.id)} <span class="muted">from ${link(t.from, "muted")}</span></li>`).join("")}</ul>` : ""}
      </article>`;
  }

  // Status buttons on a technique page: red draft, orange needs work, green reviewed, bright green learnt.
  // Clicking one saves the page file straight away, so the home tables pick up the new colour.
  const STATUS_ORDER = ["draft", "review", "complete", "learnt"];
  function statusPickerHtml(t) {
    return `<span class="status-pick" role="group" aria-label="Page status" data-id="${t.id}">
      ${STATUS_ORDER.map(s => `<button type="button" class="st-btn st-${s}" data-status="${s}" aria-pressed="${t.status === s}">${STATUS_LABEL[s]}</button>`).join("")}
      <span class="status-msg muted" role="status"></span>
    </span>`;
  }
  function wireStatusPicker() {
    const box = document.querySelector(".status-pick");
    if (!box) return;
    const msg = box.querySelector(".status-msg");
    box.querySelectorAll(".st-btn").forEach(btn => btn.addEventListener("click", async () => {
      const t = pages.get(box.dataset.id);
      const status = btn.dataset.status;
      if (!t || t.status === status) return;
      box.querySelectorAll(".st-btn").forEach(b => (b.disabled = true));
      msg.textContent = "Saving…";
      try {
        // send the version this copy came from; if the file has changed since (e.g. photos added), put the new
        // status on the file's current copy instead, so nothing else in the file is undone
        const put = page => {
          const rec = Object.assign({}, page, { status, baseVersion: page.version });
          delete rec.kind; delete rec.id; delete rec.version;
          return apiCall("PUT", `/api/pages/technique/${t.id}`, rec);
        };
        let saved, stale = false;
        try { saved = await put(t); }
        catch (e) { if (e.status === 409 && e.data.current) { stale = true; saved = await put(e.data.current); } else throw e; }
        if (stale) { storePage("technique", saved); route(); return; } // redraw the page with the file's newer content
        storePage("technique", saved);
        box.querySelectorAll(".st-btn").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.status === saved.status)));
        msg.textContent = "Saved";
        setTimeout(() => { if (msg.textContent === "Saved") msg.textContent = ""; }, 1500);
      } catch (e) {
        msg.textContent = "Couldn't save: " + e.message;
      }
      box.querySelectorAll(".st-btn").forEach(b => (b.disabled = false));
    }));
  }

  function viewTechnique(t) {
    const siblings = techsFrom(t.from).filter(x => x.id !== t.id);
    return `
      ${breadcrumbs(t)}
      <article class="page">
        <div class="titlebar">
          <h1>${esc(t.name)}</h1>
          <div class="actions"><a class="btn" href="#/edit/${t.id}">Edit</a></div>
        </div>
        <div class="meta">
          <span class="badge">${esc(t.type || t.col)}</span>
          <span class="badge attire-${attireOf(t)}">${ATTIRE_LABEL[attireOf(t)]}</span>
          ${statusPickerHtml(t)}
        </div>
        <div class="flow">
          <div class="flow-node"><small>From</small>${t.from ? link(t.from) : "—"}</div>
          <div class="flow-arrow" aria-hidden="true">→</div>
          <div class="flow-node"><small>${t.col === "sub" ? "Finish" : "To"}</small>${t.to ? link(t.to) : (t.col === "sub" ? "Tap" : "—")}</div>
        </div>
        ${contentBlock(t)}
        ${siblings.length ? `<h2>Also from ${link(t.from)}</h2><ul class="arrive">${siblings.map(s => `<li><span class="dot st-${s.status}"></span>${link(s.id)}</li>`).join("")}</ul>` : ""}
      </article>`;
  }

  function viewConcept(c) {
    return `
      ${breadcrumbs(c)}
      <article class="page">
        <div class="titlebar">
          <h1>${esc(c.name)}</h1>
          <div class="actions"><a class="btn" href="#/edit/${c.id}">Edit</a></div>
        </div>
        <div class="meta"><span class="badge">concept</span></div>
        ${contentBlock(c)}
      </article>`;
  }

  function viewAll() {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const typeGroups = {};
    techniques.forEach(t => (typeGroups[t.type || "other"] = typeGroups[t.type || "other"] || []).push(t));
    return `
      <article class="page">
        <h1>All pages</h1>
        <h2>Positions (${positions.length})</h2>
        <ul class="multicol">${positions.slice().sort(byName).map(p => `<li>${link(p.id)}</li>`).join("")}</ul>
        <h2>Concepts (${concepts.length})</h2>
        <ul class="multicol">${concepts.slice().sort(byName).map(p => `<li>${link(p.id)}</li>`).join("")}</ul>
        ${Object.keys(typeGroups).sort().map(k => `
          <h2>${esc(k[0].toUpperCase() + k.slice(1))}s (${typeGroups[k].length})</h2>
          <ul class="multicol">${typeGroups[k].sort(byName).map(t => `<li><span class="dot st-${t.status}"></span>${link(t.id)}${attireTag(t)}</li>`).join("")}</ul>`).join("")}
      </article>`;
  }

  function viewWanted() {
    return `
      <article class="page">
        <h1>Wanted pages</h1>
        <p class="lead">Suggested pages that don't exist yet. Click a red link to create it.</p>
        ${allWanted().length ? "" : `<div class="stub-box">Every suggested page has been created. Add new suggestions to the <code>wanted</code> list in wiki.json, or <a href="#/new">create a page</a>.</div>`}
        ${BASE.wanted.filter(s => s.items.length).map(s => {
          const items = s.items.map(n => {
            const p = findByName(n);
            return p ? `<li>${link(p.id)} <span class="muted">✓ created</span></li>`
                     : `<li><a class="redlink" href="#/new?name=${encodeURIComponent(n)}">${esc(n)}</a></li>`;
          });
          return `<h2>${esc(s.section)}</h2><ul class="multicol">${items.join("")}</ul>`;
        }).join("")}
      </article>`;
  }

  function viewSearch(q) {
    const n = q.trim().toLowerCase();
    const hits = n ? [...pages.values()].filter(p => (p.name + " " + (p.summary || "") + " " + (p.notes || "") + " " + (p.principles || "") + " " + (p.defense || "")).toLowerCase().includes(n)) : [];
    hits.sort((a, b) => (b.name.toLowerCase().includes(n) - a.name.toLowerCase().includes(n)) || a.name.localeCompare(b.name));
    return `
      <article class="page">
        <h1>Search: “${esc(q)}”</h1>
        ${hits.length ? `<ul class="results">${hits.map(p => `<li>${link(p.id)} <span class="badge">${p.kind === "technique" ? esc(p.type) : p.kind}</span><div class="muted">${esc(p.summary || "")}</div></li>`).join("")}</ul>`
          : `<p>No pages found. <a class="redlink" href="#/new?name=${encodeURIComponent(q)}">Create “${esc(q)}”</a></p>`}
      </article>`;
  }

  // ---------- chart drawing (Flow chart + Core game) ----------
  // Both charts are laid out by ELK, the Eclipse Layout Kernel (vendor/elk.bundled.js), with its "layered" algorithm.
  // Positions climb from negative at the bottom, through neutral, to positive at the top: each category is an ELK
  // partition, so it gets its own horizontal band, and inside it better positions sit higher. Inside the bands ELK picks the order of the positions to keep arrows short
  // and crossings few, and routes every arrow at right angles between the boxes, never behind one.
  const FLOW = { nodeW: 168, nodeH: 50, labelH: 18 };
  const CAT_ORDER = ["negative", "neutral", "positive"];
  let elk = null;

  // the positions of the simplified table, in table order (that order is ELK's tie-breaker, so pairs stay close)
  function flowNodes() {
    const nodes = new Map();
    (BASE.simpleLayout || []).forEach(sec => sec.groups.forEach(g => g.positions.forEach(id => {
      if (pages.has(id) && !nodes.has(id)) nodes.set(id, { id, cat: sec.cat });
    })));
    return nodes;
  }

  // one arrow per (from, to) pair; several transitions on the same route share it
  function flowEdges(nodes) {
    const edgeMap = new Map();
    techniques.filter(t => t.col === "transition" && nodes.has(t.from) && nodes.has(t.to) && t.from !== t.to).forEach(t => {
      const k = t.from + ">" + t.to;
      if (!edgeMap.has(k)) edgeMap.set(k, { from: t.from, to: t.to, techs: [] });
      edgeMap.get(k).techs.push(t);
    });
    return [...edgeMap.values()];
  }

  // Lay out a chart. nodes: Map id -> { id, cat, h? }; edges: [{ from, to, labelW? }] (labelW reserves room for a label).
  // opts.merge: arrows into (or out of) the same position join into one trunk, which keeps a busy chart tidy.
  // Sets x, y (centre), left, top, bottom and h on each node, and resolves to
  // { routes: [{ e, points: [[x, y], ...], label: [x, y] }], width, height, bands }.
  async function layoutChart(nodes, edges, opts) {
    opts = opts || {};
    if (!window.ELK) throw new Error("the chart library (vendor/elk.bundled.js) didn't load");
    elk = elk || new window.ELK();
    const all = [...nodes.values()];
    all.forEach(n => { n.h = n.h || FLOW.nodeH; });
    const graph = {
      id: "root",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "UP",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.partitioning.activate": "true",
        "elk.padding": "[top=20,left=44,bottom=20,right=24]",
        "elk.spacing.nodeNode": "24",
        "elk.layered.spacing.nodeNodeBetweenLayers": "40",
        "elk.spacing.edgeNode": "16",
        "elk.spacing.edgeEdge": "8",
        "elk.layered.spacing.edgeNodeBetweenLayers": "14",
        "elk.layered.spacing.edgeEdgeBetweenLayers": "8",
        "elk.layered.thoroughness": "20",
        "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
        "elk.layered.considerModelOrder.strategy": "PREFER_NODES",
        "elk.layered.mergeEdges": String(!!opts.merge)
      },
      children: all.map(n => ({
        id: n.id, width: FLOW.nodeW, height: n.h,
        layoutOptions: { "elk.partitioning.partition": String(Math.max(0, CAT_ORDER.indexOf(n.cat))) }
      })),
      edges: edges.map((e, i) => ({
        id: "e" + i, sources: [e.from], targets: [e.to],
        labels: e.labelW ? [{ id: "l" + i, text: " ", width: e.labelW, height: FLOW.labelH,
          layoutOptions: { "elk.edgeLabels.placement": "CENTER", "elk.edgeLabels.inline": "true" } }] : []
      }))
    };
    const out = await elk.layout(graph);

    const placed = new Map(out.children.map(c => [c.id, c]));
    all.forEach(n => {
      const c = placed.get(n.id);
      n.left = c.x; n.top = c.y; n.x = c.x + FLOW.nodeW / 2; n.y = c.y + n.h / 2; n.bottom = c.y + n.h;
    });

    const routes = out.edges.map((oe, i) => {
      const s = oe.sections[0];
      const points = [s.startPoint, ...(s.bendPoints || []), s.endPoint].map(p => [p.x, p.y]);
      // pull the end back a little so the arrowhead's tip touches the box instead of overlapping it
      const [px, py] = points[points.length - 2], end = points[points.length - 1];
      const len = Math.hypot(end[0] - px, end[1] - py) || 1, back = Math.min(3, len / 2);
      end[0] -= ((end[0] - px) / len) * back; end[1] -= ((end[1] - py) / len) * back;
      const l = (oe.labels || [])[0];
      let label;
      if (l) label = [l.x + l.width / 2, l.y + l.height / 2];
      else { // middle of the longest straight run
        let best = 0;
        for (let k = 1; k < points.length; k++) {
          const [ax, ay] = points[k - 1], [bx, by] = points[k], d = Math.hypot(bx - ax, by - ay);
          if (d > best) { best = d; label = [(ax + bx) / 2, (ay + by) / 2]; }
        }
      }
      return { e: edges[i], points, label };
    });

    // background bands: one per category (positive on top), split halfway across the space between categories
    const width = out.width, height = out.height;
    const spans = CAT_ORDER.slice().reverse().map(cat => {
      const ns = all.filter(n => (n.cat || "neutral") === cat);
      return ns.length ? { cat, lo: Math.min(...ns.map(n => n.top)), hi: Math.max(...ns.map(n => n.bottom)) } : null;
    }).filter(Boolean);
    const bands = spans.map((s, i) => ({
      cat: s.cat,
      y1: i === 0 ? 4 : (spans[i - 1].hi + s.lo) / 2,
      y2: i === spans.length - 1 ? height - 4 : (s.hi + spans[i + 1].lo) / 2
    }));
    return { routes, width, height, bands };
  }

  // SVG path through the points, with rounded corners
  function roundedPath(pts, radius) {
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
      const r = Math.min(radius, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2);
      if (r < 0.5) { d += ` L${cx.toFixed(1)},${cy.toFixed(1)}`; continue; }
      const ax = cx - Math.sign(cx - px) * r, ay = cy - Math.sign(cy - py) * r;
      const bx = cx + Math.sign(nx - cx) * r, by = cy + Math.sign(ny - cy) * r;
      d += ` L${ax.toFixed(1)},${ay.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`;
    }
    const [lx, ly] = pts[pts.length - 1];
    return d + ` L${lx.toFixed(1)},${ly.toFixed(1)}`;
  }

  function bandsSvg(bands, width) {
    return bands.map(b => `<rect class="flow-band band-${b.cat}" x="4" y="${b.y1.toFixed(1)}" width="${(width - 8).toFixed(1)}" height="${(b.y2 - b.y1).toFixed(1)}" rx="12"/>
      <text class="flow-band-label" transform="translate(22 ${((b.y1 + b.y2) / 2).toFixed(1)}) rotate(-90)">${b.cat}</text>`).join("");
  }

  const fitText = (s, max) => (s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…");

  function wrapLabel(name) {
    if (name.length <= 20) return [name];
    const paren = name.indexOf(" (");
    if (paren > 0) return [name.slice(0, paren), name.slice(paren + 1)];
    const mid = name.lastIndexOf(" ", Math.ceil(name.length / 2) + 3);
    return mid > 0 ? [name.slice(0, mid), name.slice(mid + 1)] : [name];
  }

  // The page is drawn straight away; the chart itself is laid out by ELK, which is asynchronous, so wireFlow() fills it in.
  function viewFlow() {
    const nodes = flowNodes();
    const offChart = techniques.filter(t => t.col === "transition" && nodes.has(t.from) && t.to && !nodes.has(t.to)).length;
    return `
      <article class="page flow-page">
        <h1>Flow chart</h1>
        <p class="lead">The positions in the simplified table, joined by the transitions between them. Click a position to see its submissions.</p>
        <p class="muted flow-key">Positions climb from negative at the bottom, through neutral, to positive at the top, so most arrows point up: towards a better position. Arrows are transitions; arrows heading to the same position join up before they arrive. Hover a position to pick out its arrows: gold ones leave it, blue ones lead into it. Click it to list its submissions and transitions. The number on a position is how many submissions it has.${offChart ? ` ${offChart} ${offChart === 1 ? "transition leads" : "transitions lead"} to positions outside the simplified table, so ${offChart === 1 ? "it's" : "they're"} listed in the side panel instead.` : ""}</p>
        <div class="flow-layout">
          <div class="flow-scroll" id="flowBox"><p class="muted flow-wait">Drawing the chart…</p></div>
          <aside class="flow-panel" id="flowPanel" aria-live="polite"><p class="muted">Click a position to see its submissions.</p></aside>
        </div>
      </article>`;
  }

  async function flowChartSvg() {
    const nodes = flowNodes();
    const edges = flowEdges(nodes);
    const { routes, width, height, bands } = await layoutChart(nodes, edges, { merge: true });
    // arrows share trunks, so an arrow on its own can't say which transitions it carries: the side panel lists them
    const edgeSvg = routes.map(r => `<g class="flow-edge" data-from="${r.e.from}" data-to="${r.e.to}">
        <path class="line" d="${roundedPath(r.points, 6)}" marker-end="url(#flow-arrow)"/>
      </g>`).join("");
    const nodeSvg = [...nodes.values()].map(n => {
      const p = pages.get(n.id);
      const lines = wrapLabel(p.name);
      const subs = techsFrom(n.id, "sub").length;
      return `<g class="flow-node cat-${n.cat}" data-id="${n.id}" tabindex="0" role="button" aria-label="${esc(p.name)}: ${subs} submissions">
        <rect x="${n.left}" y="${n.top}" width="${FLOW.nodeW}" height="${n.h}" rx="10"/>
        <text x="${n.x}" y="${n.y + (lines.length > 1 ? -3 : 4)}">${lines.map((l, i) => `<tspan x="${n.x}" dy="${i ? 14 : 0}">${esc(l)}</tspan>`).join("")}</text>
        ${subs ? `<g class="flow-badge"><circle cx="${n.left + FLOW.nodeW - 4}" cy="${n.top + 4}" r="10"/><text x="${n.left + FLOW.nodeW - 4}" y="${n.top + 8}">${subs}</text></g>` : ""}
      </g>`;
    }).join("");
    return `<svg id="flow" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}" width="${width.toFixed(0)}" height="${height.toFixed(0)}" role="group" aria-label="Flow chart of positions and transitions">
        <defs>${["flow-arrow", "flow-arrow-out", "flow-arrow-in"].map(m => `<marker id="${m}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>`).join("")}</defs>
        ${bandsSvg(bands, width)}<g class="flow-edges">${edgeSvg}</g>${nodeSvg}
      </svg>`;
  }

  function flowPanelHtml(id) {
    const p = pages.get(id);
    const subs = techsFrom(id, "sub");
    const trans = techsFrom(id, "transition");
    const onChart = new Set([...document.querySelectorAll("#flow .flow-node")].map(n => n.dataset.id));
    return `
      <h2>${link(id)}</h2>
      <h3>Submissions (${subs.length})</h3>
      ${subs.length ? `<ul>${subs.map(t => `<li>${link(t.id)}</li>`).join("")}</ul>` : `<p class="muted">None yet. <a href="#/new?from=${id}&col=sub">Add one</a></p>`}
      <h3>Transitions (${trans.length})</h3>
      ${trans.length ? `<ul>${trans.map(t => `<li>${link(t.id)} <span class="muted">→ ${t.to ? link(t.to, "muted") : "?"}${t.to && !onChart.has(t.to) ? " (not on chart)" : ""}</span></li>`).join("")}</ul>` : `<p class="muted">None yet.</p>`}`;
  }

  async function wireFlow(selected) {
    const box = document.getElementById("flowBox");
    if (!box) return;
    try {
      const svgHtml = await flowChartSvg();
      if (!box.isConnected) return; // moved to another page while the chart was being laid out
      box.innerHTML = svgHtml;
    } catch (e) {
      if (box.isConnected) box.innerHTML = `<p class="muted flow-wait">Couldn't draw the chart: ${esc(e.message)}</p>`;
      return;
    }
    const svg = document.getElementById("flow");
    const panel = document.getElementById("flowPanel");
    let current = null; // the clicked position; hovering shows another one's arrows until the mouse leaves
    // gold arrows leave the position ("out"), blue arrows lead into it ("in"); id null clears the highlight
    const mark = id => {
      svg.classList.toggle("has-selection", !!id);
      svg.querySelectorAll(".flow-edge").forEach(e => {
        const isOut = !!id && e.dataset.from === id, isIn = !!id && e.dataset.to === id && !isOut;
        e.classList.toggle("out", isOut);
        e.classList.toggle("in", isIn);
        e.querySelector("path.line").setAttribute("marker-end", `url(#${isOut ? "flow-arrow-out" : isIn ? "flow-arrow-in" : "flow-arrow"})`);
        if (isOut || isIn) e.parentNode.appendChild(e); // draw picked-out arrows over the shared trunks
      });
    };
    const select = id => {
      if (!pages.has(id)) return;
      current = id;
      mark(id);
      svg.querySelectorAll(".flow-node").forEach(n => n.classList.toggle("selected", n.dataset.id === id));
      panel.innerHTML = flowPanelHtml(id);
      history.replaceState(null, "", "#/flow?node=" + encodeURIComponent(id));
    };
    svg.querySelectorAll(".flow-node").forEach(n => {
      n.addEventListener("click", () => select(n.dataset.id));
      n.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(n.dataset.id); } });
      n.addEventListener("mouseenter", () => mark(n.dataset.id));
      n.addEventListener("mouseleave", () => mark(current));
      n.addEventListener("focus", () => mark(n.dataset.id));
      n.addEventListener("blur", () => mark(current));
    });
    if (selected) select(selected);
  }

  // ---------- core game ----------
  // Every position in the simplified table gets 2 sub and 2 transition dropdowns.
  // Picks are saved to core-game.json; "Generate flowchart" draws the game from them.
  let corePicks = {};
  const PICK_KEY = { sub: "subs", transition: "transitions" };
  const simpleIds = () => (BASE.simpleLayout || []).flatMap(s => s.groups.flatMap(g => g.positions)).filter(id => pages.has(id));
  const validPick = (pid, kind, id) => { const t = pages.get(id); return t && t.kind === "technique" && t.from === pid && t.col === kind ? t : null; };
  const picksFor = (pid, kind, picks = corePicks) => [...new Set(((picks[pid] || {})[PICK_KEY[kind]] || []).filter(Boolean))].map(id => validPick(pid, kind, id)).filter(Boolean);
  // the game a set of picks makes, as text, so two sets of picks can be compared
  const gameKey = picks => JSON.stringify(simpleIds().map(pid => ["sub", "transition"].map(kind => picksFor(pid, kind, picks).map(t => t.id))));

  // The generated chart stays on the page until it's generated again: it's drawn from a copy of the picks made
  // when Generate was clicked (kept in this browser, so it survives a reload), not from the live dropdowns.
  // When the dropdowns no longer match that copy, the chart is marked out of date.
  const CHART_KEY = "grapplewiki-core-chart";
  let chartPicks = (() => { try { return JSON.parse(localStorage.getItem(CHART_KEY)); } catch (e) { return null; } })();
  let chartHtml = null; // the drawn chart for chartPicks, so coming back to the page doesn't lay it out again
  const chartStale = () => !!chartPicks && gameKey(chartPicks) !== gameKey(corePicks);
  // how many moves the picks hold: { subs, transitions } (a move picked in both dropdowns of a pair counts once)
  const pickCount = (picks = corePicks) => simpleIds().reduce((c, pid) => {
    c.subs += picksFor(pid, "sub", picks).length; c.transitions += picksFor(pid, "transition", picks).length; return c;
  }, { subs: 0, transitions: 0 });
  const pickCountText = () => {
    const { subs, transitions } = pickCount(), n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    return `<strong>${n(subs + transitions, "move")}</strong> in your game: ${n(subs, "submission")} and ${n(transitions, "transition")}.`;
  };
  const hasPicks = () => simpleIds().some(pid => picksFor(pid, "sub").length || picksFor(pid, "transition").length);

  // Unsaved picks survive moving around the wiki; they're only reloaded from the file when nothing is unsaved.
  let coreDirty = false;
  window.addEventListener("beforeunload", e => { if (coreDirty) { e.preventDefault(); e.returnValue = ""; } });

  // A position with only 1 or 2 options for subs (or transitions) starts with them all picked,
  // unless the saved game already has a list for it (an empty list means you cleared it).
  function prefillCorePicks(picks = corePicks) {
    let filled = false;
    simpleIds().forEach(pid => ["sub", "transition"].forEach(kind => {
      const key = PICK_KEY[kind];
      if (picks[pid] && Array.isArray(picks[pid][key])) return;
      const opts = techsFrom(pid, kind);
      if (!opts.length || opts.length > 2) return;
      picks[pid] = picks[pid] || {};
      picks[pid][key] = opts.map(t => t.id);
      filled = true;
    }));
    return filled;
  }

  // The ids of every move in the current core game, as the Game picker page would show it:
  // the unsaved picks if there are any, otherwise the saved game (with the same pre-filled dropdowns).
  function currentGamePicks() {
    if (coreDirty) return corePicks;
    const picks = JSON.parse(JSON.stringify((BASE.coreGame && BASE.coreGame.picks) || {}));
    prefillCorePicks(picks);
    return picks;
  }
  function coreGameIds() {
    const picks = currentGamePicks();
    const ids = new Set();
    simpleIds().forEach(pid => ["sub", "transition"].forEach(kind => picksFor(pid, kind, picks).forEach(t => ids.add(t.id))));
    return ids;
  }

  // ---------- your game: a readable report of everything in the core game ----------
  function viewYourGame() {
    const picks = currentGamePicks();
    const game = (BASE.simpleLayout || []).map(sec => ({
      cat: sec.cat,
      positions: sec.groups.flatMap(g => g.positions).filter(pid => pages.has(pid))
        .map(pid => ({ pid, subs: picksFor(pid, "sub", picks), transitions: picksFor(pid, "transition", picks) }))
    }));
    const all = game.flatMap(sec => sec.positions);
    const played = all.filter(p => p.subs.length || p.transitions.length);
    const moves = played.flatMap(p => [...p.subs, ...p.transitions]);
    if (!moves.length) return `
      <article class="page yg-page"><h1>Your game</h1>
      <p class="lead">You haven't picked any moves yet. Build your game on the <a href="#/core-game">Game picker</a> page.</p></article>`;

    const nSubs = played.reduce((a, p) => a + p.subs.length, 0), nTrans = moves.length - nSubs;
    const gi = moves.filter(t => attireOf(t) === "gi").length, nogi = moves.filter(t => attireOf(t) === "no-gi").length;
    const unfinished = moves.filter(t => t.status === "draft");
    const posName = id => (pages.get(id) || { name: id }).name;

    // where the game gets stuck, or never goes
    const playedIds = new Set(played.map(p => p.pid));
    const reached = new Set(moves.filter(t => t.col === "transition" && t.to).map(t => t.to));
    const deadEnds = [...reached].filter(id => !playedIds.has(id));
    const noExit = played.filter(p => !p.transitions.length).map(p => p.pid);
    const unused = all.filter(p => !playedIds.has(p.pid)).map(p => p.pid);

    const steps = t => t.steps && t.steps.length ? `<ol class="yg-steps">${t.steps.map(x => `<li>${wikiInline(x)}</li>`).join("")}</ol>` : "";
    const move = t => `
      <li class="yg-move">
        <div class="yg-move-head">${link(t.id)}${t.col === "transition" && t.to ? ` <span class="yg-to">→ ${link(t.to)}</span>` : ""}${attireTag(t)}${t.status === "draft" ? ` <span class="badge st-draft">${STATUS_LABEL.draft}</span>` : ""}</div>
        ${t.summary ? `<p class="yg-summary">${esc(t.summary)}</p>` : ""}
        ${steps(t)}
      </li>`;
    const column = (label, kind, ts) => `
      <div class="yg-col yg-${kind}">
        <h4>${label} <span class="muted">(${ts.length})</span></h4>
        ${ts.length ? `<ul class="yg-moves">${ts.map(move).join("")}</ul>` : `<p class="muted yg-none">None picked</p>`}
      </div>`;

    const glance = game.map(sec => {
      const rows = sec.positions.filter(p => playedIds.has(p.pid));
      if (!rows.length) return "";
      return `<tr class="cg-band"><th colspan="3" class="cat-${sec.cat}">${esc(sec.cat)}</th></tr>` + rows.map(p => `
        <tr>
          <th scope="row"><a href="#/your-game" data-jump="yg-${p.pid}">${esc(posName(p.pid))}</a></th>
          <td>${p.subs.map(t => esc(t.name)).join("<br>") || `<span class="muted">—</span>`}</td>
          <td>${p.transitions.map(t => `${esc(t.name)} <span class="muted">→ ${esc(posName(t.to))}</span>`).join("<br>") || `<span class="muted">—</span>`}</td>
        </tr>`).join("");
    }).join("");

    const detail = game.map(sec => {
      const ps = sec.positions.filter(p => playedIds.has(p.pid));
      if (!ps.length) return "";
      return `<section class="yg-cat">
        <h3 class="yg-cat-h cat-${sec.cat}">${esc(sec.cat)}</h3>
        ${ps.map(p => `
          <div class="yg-pos" id="yg-${p.pid}">
            <h4 class="yg-pos-h">${link(p.pid)}</h4>
            <div class="yg-cols">${column("Submissions", "sub", p.subs)}${column("Transitions", "transition", p.transitions)}</div>
          </div>`).join("")}
      </section>`;
    }).join("");

    const gap = (title, ids, note) => ids.length ? `<li><strong>${title}</strong> ${note}<br>${ids.map(id => link(id)).join(", ")}</li>` : "";
    const gaps = gap("Dead ends.", deadEnds, "Your transitions lead here, but you have no moves picked from here:")
      + gap("No way out.", noExit, "You have submissions here but no transition to move on:")
      + gap("Not in your game.", unused, "Positions in the simplified table with nothing picked:");
    const source = coreDirty ? "Includes changes on the Game picker page that aren't saved yet."
      : (BASE.coreGame && BASE.coreGame.saved ? "From your saved game (core-game.json)." : "Not saved yet.");

    return `
      <article class="page yg-page">
        <div class="titlebar">
          <h1>Your game</h1>
          <div class="actions"><a class="btn" href="#/core-game">Edit picks</a><button type="button" class="btn" id="ygPrint">Print</button></div>
        </div>
        <p class="lead">Everything in your core game, position by position: how you finish from each one, how you move on, and how each move goes.</p>
        <p class="muted yg-source">${source}</p>

        <div class="yg-stats">
          <div><b>${played.length}</b><span>positions</span></div>
          <div><b>${moves.length}</b><span>moves</span></div>
          <div class="yg-stat-sub"><b>${nSubs}</b><span>submissions</span></div>
          <div class="yg-stat-transition"><b>${nTrans}</b><span>transitions</span></div>
          <div><b>${gi}</b><span>gi only</span></div>
          <div><b>${nogi}</b><span>no-gi only</span></div>
        </div>

        <h2>At a glance</h2>
        <div class="cg-scroll">
          <table class="cg-table yg-glance">
            <thead><tr><th>Position</th><th class="h-sub">Submissions</th><th class="h-transition">Transitions</th></tr></thead>
            <tbody>${glance}</tbody>
          </table>
        </div>

        <h2>Flowchart</h2>
        <div id="ygChart" class="yg-chart"></div>

        ${gaps ? `<h2>Gaps to look at</h2><ul class="yg-gaps">${gaps}</ul>` : ""}
        ${unfinished.length ? `<p class="muted yg-unfinished">${unfinished.length} ${unfinished.length === 1 ? "move in your game isn't" : "moves in your game aren't"} finished in the wiki yet: ${unfinished.map(t => link(t.id)).join(", ")}.</p>` : ""}

        <h2>Move by move</h2>
        ${detail}
      </article>`;
  }

  // One cell of the picker: a dropdown for each picked move, each with a remove button, then an Add button.
  // A dropdown only offers moves not already picked in the same cell.
  function coreCellHtml(pid, kind) {
    const opts = techsFrom(pid, kind);
    if (!opts.length) return `<span class="muted">None yet</span>`;
    const word = kind === "sub" ? "submission" : "transition", name = esc(pages.get(pid).name);
    const list = (corePicks[pid] || {})[PICK_KEY[kind]] || [];
    const optLabel = t => esc(t.name) + (t.col === "transition" && t.to ? " → " + esc((pages.get(t.to) || { name: t.to }).name) : "");
    const picks = list.map((cur, i) => {
      const taken = new Set(list.filter((v, j) => v && j !== i));
      return `<div class="cg-pick">
          <select data-i="${i}" aria-label="${name}: ${word} ${i + 1}">
            <option value="">—</option>${opts.filter(t => !taken.has(t.id)).map(t => `<option value="${t.id}"${t.id === cur ? " selected" : ""}>${optLabel(t)}</option>`).join("")}
          </select>
          <button type="button" class="cg-remove" data-i="${i}" title="Remove" aria-label="Remove ${name} ${word} ${i + 1}">×</button>
        </div>`;
    }).join("");
    const full = list.length >= opts.length;
    return picks + `<button type="button" class="cg-add"${full ? " disabled" : ""} title="${full ? "Every " + word + " from here is already added" : ""}">+ Add ${word}</button>`;
  }

  function viewCoreGame() {
    if (!coreDirty) {
      corePicks = JSON.parse(JSON.stringify((BASE.coreGame && BASE.coreGame.picks) || {}));
      Object.values(corePicks).forEach(p => Object.values(PICK_KEY).forEach(k => { if (Array.isArray(p[k])) p[k] = p[k].filter(Boolean); }));
      if (prefillCorePicks()) coreDirty = true;
    }
    const rows = (BASE.simpleLayout || []).map(sec => {
      const ids = sec.groups.flatMap(g => g.positions).filter(id => pages.has(id));
      if (!ids.length) return "";
      return `<tr class="cg-band"><th colspan="3" class="cat-${sec.cat}">${esc(sec.cat)}</th></tr>` + ids.map(pid => `
        <tr>
          <th scope="row">${link(pid)}</th>
          <td class="cg-cell" data-pos="${pid}" data-kind="sub">${coreCellHtml(pid, "sub")}</td>
          <td class="cg-cell" data-pos="${pid}" data-kind="transition">${coreCellHtml(pid, "transition")}</td>
        </tr>`).join("");
    }).join("");
    return `
      <article class="page cg-page">
        <h1>Game picker</h1>
        <p class="lead">Build your game: add as many submissions and transitions as you like to each position, then generate a flowchart of it.</p>
        <p class="cg-count" id="cgCount" aria-live="polite">${pickCountText()}</p>
        <div class="cg-scroll">
          <table class="cg-table">
            <thead><tr><th>Position</th><th class="h-sub">Submissions</th><th class="h-transition">Transitions</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="formbar cg-actions">
          <button type="button" class="btn primary" id="cgGenerate">Generate flowchart</button>
          <button type="button" class="btn" id="cgSave">Save game</button>
          <button type="button" class="btn" id="cgClear">Clear all</button>
          <span class="muted" id="cgStatus" role="status"></span>
        </div>
        <div id="cgChart"></div>
      </article>`;
  }

  // draw the built game: chosen positions, chosen transitions as labelled arrows, chosen subs inside each position.
  // Laid out by the same engine as the Flow chart page (layoutChart). Positions outside the simplified table are dashed.
  // opts.report: drawn on the Your game page, so it gets its own heading and no "out of date" marker
  async function coreGameChart(picks, opts = {}) {
    const simple = flowNodes();
    const nodes = new Map(), edges = [];
    const addNode = id => {
      if (nodes.has(id)) return;
      const g = simple.get(id);
      nodes.set(id, g ? Object.assign({}, g) : { id, off: true, cat: ((placements[id] || [])[0] || {}).cat || "neutral" });
    };
    simpleIds().forEach(pid => {
      const subs = picksFor(pid, "sub", picks), trans = picksFor(pid, "transition", picks);
      if (!subs.length && !trans.length) return;
      addNode(pid);
      nodes.get(pid).subs = subs;
      trans.forEach(t => {
        if (t.to && pages.has(t.to) && t.to !== pid) { addNode(t.to); edges.push({ from: pid, to: t.to, tech: t, labelW: t.name.length * 6 + 14 }); }
      });
    });
    if (!nodes.size) return `<p class="muted">Pick some submissions or transitions first.</p>`;
    nodes.forEach(n => { n.subs = n.subs || []; n.h = FLOW.nodeH + n.subs.length * 15; });

    const { routes, width, height, bands } = await layoutChart(nodes, edges);
    const edgeSvg = routes.map(r => {
      const t = r.e.tech, [lx, ly] = r.label, w = r.e.labelW;
      return `<g class="cg-edge" data-from="${r.e.from}" data-to="${r.e.to}"><title>${esc(t.name)}</title>
        <path d="${roundedPath(r.points, 8)}" marker-end="url(#cg-arrow)"/>
        <a href="${href(t)}"><rect x="${(lx - w / 2).toFixed(1)}" y="${(ly - 9).toFixed(1)}" width="${w}" height="18" rx="9"/>
        <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}">${esc(t.name)}</text></a>
      </g>`;
    }).join("");
    const nodeSvg = [...nodes.values()].map(n => {
      const p = pages.get(n.id), lines = wrapLabel(p.name), top = n.top;
      return `<g class="flow-node cg-node cat-${n.cat}${n.off ? " off" : ""}" data-id="${n.id}">
        <a href="${href(p)}"><rect x="${n.x - FLOW.nodeW / 2}" y="${top}" width="${FLOW.nodeW}" height="${n.h}" rx="10"/>
        <text x="${n.x}" y="${top + (lines.length > 1 ? 19 : 29)}">${lines.map((l, i) => `<tspan x="${n.x}" dy="${i ? 14 : 0}">${esc(l)}</tspan>`).join("")}</text></a>
        ${n.subs.map((t, i) => `<a href="${href(t)}"><title>${esc(t.name)}</title><text class="cg-sub" x="${n.x}" y="${top + FLOW.nodeH + i * 15 + 2}">⊗ ${esc(fitText(t.name, 24))}</text></a>`).join("")}
      </g>`;
    }).join("");
    const subCount = [...nodes.values()].reduce((a, n) => a + n.subs.length, 0);
    return `
      ${opts.report ? "" : `<h2>Your game <span class="cg-stale" id="cgStale" hidden title="Your picks have changed since this chart was drawn">⚠ Out of date</span></h2>
      <p class="cg-stale-note" id="cgStaleNote" hidden>You've changed your picks since this chart was drawn. Click <strong>Regenerate flowchart</strong> to update it.</p>`}
      <p class="muted flow-key">${nodes.size} positions, ${edges.length} transitions, ${subCount} submissions. Arrows are your transitions; ⊗ marks a submission. Hover a position to pick out its arrows: gold ones leave it, blue ones lead into it. Click anything to open its page.${[...nodes.values()].some(n => n.off) ? " Dashed positions aren't in the simplified table." : ""}</p>
      <div class="flow-scroll">
        <svg id="cgSvg" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}" width="${width.toFixed(0)}" height="${height.toFixed(0)}" role="img" aria-label="Flowchart of your core game">
          <defs><marker id="cg-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>
            <marker id="cg-arrow-in" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
          ${bandsSvg(bands, width)}<g>${edgeSvg}</g>${nodeSvg}
        </svg>
      </div>`;
  }

  // Hovering a position on a game chart: arrows leaving it stay gold ("out"); arrows coming into it turn blue ("in").
  // Used by the chart on the Game picker page and the one on the Your game page.
  function wireGameChartHover(svg) {
    if (!svg) return;
    svg.querySelectorAll(".cg-node").forEach(n => {
      const id = n.dataset.id;
      n.addEventListener("mouseenter", () => {
        svg.classList.add("has-focus");
        svg.querySelectorAll(".cg-edge").forEach(e => {
          const isIn = e.dataset.to === id, isOut = e.dataset.from === id;
          e.classList.toggle("focus", isIn || isOut);
          e.classList.toggle("in", isIn && !isOut);
          e.classList.toggle("out", isOut);
          e.querySelector("path").setAttribute("marker-end", `url(#${isIn && !isOut ? "cg-arrow-in" : "cg-arrow"})`);
        });
      });
      n.addEventListener("mouseleave", () => {
        svg.classList.remove("has-focus");
        svg.querySelectorAll(".cg-edge").forEach(e => {
          e.classList.remove("in", "out");
          e.querySelector("path").setAttribute("marker-end", "url(#cg-arrow)");
        });
      });
    });
  }

  // The Your game page draws its flowchart from the same picks as the rest of the report (currentGamePicks),
  // laid out once per set of picks and kept, so coming back to the page doesn't lay it out again.
  let ygChart = { key: null, html: null };
  async function wireYourGameChart() {
    const box = document.getElementById("ygChart");
    if (!box) return;
    const picks = currentGamePicks(), key = gameKey(picks);
    if (ygChart.key !== key) {
      box.innerHTML = `<p class="muted">Drawing your game…</p>`;
      try { ygChart = { key, html: await coreGameChart(picks, { report: true }) }; }
      catch (e) { if (box.isConnected) box.innerHTML = `<p class="muted">Couldn't draw the chart: ${esc(e.message)}</p>`; return; }
    }
    if (!box.isConnected) return; // moved to another page meanwhile
    box.innerHTML = ygChart.html;
    wireGameChartHover(box.querySelector("#cgSvg"));
  }

  function wireCoreGame() {
    const page = document.querySelector(".cg-page");
    if (!page) return;
    const status = document.getElementById("cgStatus");
    const genBtn = document.getElementById("cgGenerate");
    const saveBtn = document.getElementById("cgSave");
    const saved = !!(BASE.coreGame && BASE.coreGame.saved);
    const refresh = () => {
      const stale = chartStale();
      document.getElementById("cgCount").innerHTML = pickCountText();
      genBtn.disabled = !hasPicks() && !stale;
      genBtn.textContent = chartPicks ? "Regenerate flowchart" : "Generate flowchart";
      genBtn.classList.toggle("needs-update", stale);
      genBtn.title = stale ? "Your picks have changed since the chart was drawn" : "";
      saveBtn.disabled = !coreDirty;
      saveBtn.classList.toggle("primary", coreDirty);
      genBtn.classList.toggle("primary", !chartPicks || stale || !coreDirty);
      document.querySelectorAll("#cgStale, #cgStaleNote").forEach(el => { el.hidden = !stale; });
      status.textContent = coreDirty ? (saved ? "Unsaved changes" : "Not saved yet") : (saved ? "Saved to core-game.json" : "");
    };
    const setDirty = () => { coreDirty = true; refresh(); };
    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      status.textContent = "Saving…";
      try {
        const clean = {};
        Object.entries(corePicks).forEach(([pid, p]) => {
          clean[pid] = {};
          Object.values(PICK_KEY).forEach(k => { if (Array.isArray(p[k])) clean[pid][k] = p[k].filter(Boolean); });
        });
        const res = await apiCall("PUT", "/api/core-game", { picks: clean });
        BASE.coreGame = { picks: res.picks, saved: true };
        coreDirty = false;
        status.textContent = "Saved to core-game.json";
        saveBtn.classList.remove("primary");
        genBtn.classList.add("primary");
      } catch (e) {
        status.textContent = "Couldn't save: " + e.message;
        saveBtn.disabled = false;
      }
    });
    // the picker cells: change a dropdown, add one, or remove one; the cell is redrawn so its dropdowns' options stay right
    const listFor = (pos, kind) => {
      const pick = corePicks[pos] = corePicks[pos] || {};
      return pick[PICK_KEY[kind]] = pick[PICK_KEY[kind]] || [];
    };
    const redraw = (cell, focusIndex) => {
      cell.innerHTML = coreCellHtml(cell.dataset.pos, cell.dataset.kind);
      const sels = cell.querySelectorAll("select");
      if (focusIndex !== undefined) (sels[focusIndex] || cell.querySelector(".cg-add:not([disabled])") || sels[sels.length - 1] || { focus() {} }).focus();
    };
    page.querySelector(".cg-table").addEventListener("change", e => {
      const sel = e.target.closest(".cg-cell select"), cell = sel && sel.closest(".cg-cell");
      if (!cell) return;
      listFor(cell.dataset.pos, cell.dataset.kind)[Number(sel.dataset.i)] = sel.value || null;
      redraw(cell, Number(sel.dataset.i));
      setDirty();
    });
    page.querySelector(".cg-table").addEventListener("click", e => {
      const btn = e.target.closest(".cg-add, .cg-remove"), cell = btn && btn.closest(".cg-cell");
      if (!cell || btn.disabled) return;
      const list = listFor(cell.dataset.pos, cell.dataset.kind);
      if (btn.classList.contains("cg-add")) { list.push(null); redraw(cell, list.length - 1); }
      else { const i = Number(btn.dataset.i); list.splice(i, 1); redraw(cell, Math.min(i, list.length)); }
      setDirty();
    });
    const box = document.getElementById("cgChart");
    // draw the chart for chartPicks into the page (from the cache when it's already been laid out)
    const showChart = async () => {
      if (!chartPicks) { box.innerHTML = ""; return; }
      if (!chartHtml) {
        box.innerHTML = `<p class="muted">Drawing your game…</p>`;
        try { chartHtml = await coreGameChart(chartPicks); }
        catch (e) { if (box.isConnected) box.innerHTML = `<p class="muted">Couldn't draw the chart: ${esc(e.message)}</p>`; return; }
      }
      if (!box.isConnected) return; // moved to another page meanwhile
      box.innerHTML = chartHtml;
      refresh();
      wireGameChartHover(document.getElementById("cgSvg"));
    };
    genBtn.addEventListener("click", async () => {
      chartPicks = JSON.parse(JSON.stringify(corePicks));
      chartHtml = null;
      try { localStorage.setItem(CHART_KEY, JSON.stringify(chartPicks)); } catch (e) { /* kept for this visit only */ }
      refresh();
      await showChart();
      box.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    document.getElementById("cgClear").addEventListener("click", () => {
      if (!hasPicks() || !confirm("Clear every pick in your core game? (Nothing changes in the file until you click Save game.)")) return;
      // explicit empties, so cleared dropdowns don't get pre-filled again
      corePicks = {};
      simpleIds().forEach(pid => { corePicks[pid] = { subs: [], transitions: [] }; });
      page.querySelectorAll(".cg-cell").forEach(cell => redraw(cell));
      setDirty(); // the chart stays, marked out of date, until it's generated again
    });
    refresh();
    showChart();
  }

  // ---------- move list: the current game as a plain list, easy to copy ----------
  // Same source as the Your game page (currentGamePicks), grouped by simplified-table position.
  function moveListSections() {
    const picks = currentGamePicks();
    return simpleIds().map(pid => ({
      pid,
      moves: ["sub", "transition"].flatMap(kind => picksFor(pid, kind, picks))
    })).filter(s => s.moves.length);
  }
  const moveLine = t => t.name + (t.col === "transition" && t.to ? " → " + (pages.get(t.to) || { name: t.to }).name : "");
  function moveListText(sections) {
    return sections.map(s => pages.get(s.pid).name + "\n" + s.moves.map(t => "- " + moveLine(t)).join("\n")).join("\n\n") + "\n";
  }

  function viewMoveList() {
    const sections = moveListSections();
    const total = sections.reduce((n, s) => n + s.moves.length, 0);
    if (!total) return `<article class="page"><h1>Move list</h1>
      <p class="lead">Your game is empty. Pick some moves on the <a href="#/core-game">Game picker</a> first.</p></article>`;
    return `
      <article class="page ml-page">
        <div class="titlebar">
          <h1>Move list</h1>
          <div class="actions"><button type="button" class="btn primary" id="mlCopy">Copy list</button></div>
        </div>
        <p class="muted">${total} moves in ${sections.length} positions.${coreDirty ? " Includes unsaved picks from the Game picker." : ""} <span id="mlStatus" role="status"></span></p>
        <div class="ml-list" id="mlList">${sections.map(s => `
          <section>
            <h2>${link(s.pid)}</h2>
            <ul>${s.moves.map(t => `<li>${link(t.id)}${t.col === "transition" && t.to ? ` <span class="muted">→ ${esc((pages.get(t.to) || { name: t.to }).name)}</span>` : ""}</li>`).join("")}</ul>
          </section>`).join("")}
        </div>
      </article>`;
  }

  function wireMoveList() {
    const btn = document.getElementById("mlCopy");
    if (!btn) return;
    const status = document.getElementById("mlStatus");
    btn.addEventListener("click", async () => {
      const sections = moveListSections();
      const text = moveListText(sections);
      const count = sections.reduce((n, s) => n + s.moves.length, 0);
      try {
        await navigator.clipboard.writeText(text);
      } catch (e) {
        // older browsers / blocked clipboard: copy through a hidden text box
        const box = document.createElement("textarea");
        box.value = text;
        box.setAttribute("readonly", "");
        box.style.position = "fixed"; box.style.opacity = "0";
        document.body.appendChild(box);
        box.select();
        const ok = document.execCommand("copy");
        box.remove();
        if (!ok) { status.textContent = "Couldn't copy. Select the list and copy it by hand."; return; }
      }
      status.textContent = `Copied ${count} moves.`;
      btn.textContent = "Copied ✓";
      setTimeout(() => { btn.textContent = "Copy list"; }, 1800);
    });
  }

  // ---------- study guide: the moves in the current game as one list the user puts in order ----------
  // The order is saved in study-guide.json; moves new to the game go at the end (in Move list order),
  // and moves no longer in the game drop out of the list but keep their place in the file.
  function studyGuideMoves() {
    const inGame = moveListSections().flatMap(s => s.moves);
    const byId = new Map(inGame.map(t => [t.id, t]));
    const saved = ((BASE.studyGuide && BASE.studyGuide.order) || []).filter(id => byId.has(id));
    const seen = new Set(saved);
    return saved.map(id => byId.get(id)).concat(inGame.filter(t => !seen.has(t.id)));
  }
  const studyLine = t => t.name + " (" + ((pages.get(t.from) || { name: t.from || "?" }).name) + ")";
  // colour key: the starting position's home-table category (positive / neutral / negative) and sub vs transition
  const SG_CAT_LABEL = { positive: "Advantageous", neutral: "Neutral", negative: "Disadvantageous" };
  const sgCat = t => { const pl = (placements[t.from] || [])[0]; return pl && SG_CAT_LABEL[pl.cat] ? pl.cat : "neutral"; };
  const sgKind = t => (t.col === "sub" ? "sub" : "transition");

  function viewStudyGuide() {
    const moves = studyGuideMoves();
    if (!moves.length) return `<article class="page"><h1>Study guide</h1>
      <p class="lead">Your game is empty. Pick some moves on the <a href="#/core-game">Game picker</a> first.</p></article>`;
    const done = new Set((BASE.studyGuide && BASE.studyGuide.done) || []);
    const doneCount = moves.filter(t => done.has(t.id)).length;
    return `
      <article class="page sg-page">
        <div class="titlebar">
          <h1>Study guide</h1>
          <div class="actions"><button type="button" class="btn" id="sgCopy">Copy list</button></div>
        </div>
        <div class="sg-progress" id="sgProgress">${sgProgressHtml(doneCount, moves.length)}</div>
        <p class="muted">Tick a move off when you've studied it. Drag a move, or use its ↑ ↓ buttons, to put them in the order you want to study them. Changes save automatically. <span id="sgStatus" role="status"></span></p>
        <ul class="sg-legend" aria-label="Colour key">${["positive", "negative", "neutral"].flatMap(cat => ["sub", "transition"].map(kind => `
          <li class="sg-${cat} sg-${kind}"><span class="sg-swatch" aria-hidden="true"></span>${SG_CAT_LABEL[cat]} position · ${kind === "sub" ? "submission" : "transition"}</li>`)).join("")}
        </ul>
        <ol class="sg-list" id="sgList">${moves.map(t => `
          <li draggable="true" data-id="${esc(t.id)}" class="sg-${sgCat(t)} sg-${sgKind(t)}${done.has(t.id) ? " done" : ""}" title="${SG_CAT_LABEL[sgCat(t)]} position · ${sgKind(t) === "sub" ? "submission" : "transition"}">
            <span class="sg-handle" aria-hidden="true">⋮⋮</span>
            <input type="checkbox" class="sg-check"${done.has(t.id) ? " checked" : ""} aria-label="Done: ${esc(studyLine(t))}">
            <span class="sg-name">${link(t.id)} <span class="muted">(${esc((pages.get(t.from) || { name: t.from || "?" }).name)})</span></span>
            <span class="sg-btns">
              <button type="button" class="sg-move" data-dir="-1" aria-label="Move ${esc(t.name)} up">↑</button>
              <button type="button" class="sg-move" data-dir="1" aria-label="Move ${esc(t.name)} down">↓</button>
            </span>
          </li>`).join("")}
        </ol>
      </article>`;
  }

  // the "N of M done" count and the percentage-complete bar under the Study guide title
  function sgProgressHtml(doneCount, total) {
    const pct = total ? Math.round(doneCount / total * 100) : 0;
    return `<p><strong>${doneCount} of ${total} done</strong> <span class="muted">(${pct}%)</span></p>
      <div class="sg-bar" role="progressbar" aria-label="Study guide progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`;
  }

  function wireStudyGuide() {
    const list = document.getElementById("sgList");
    if (!list) return;
    const status = document.getElementById("sgStatus");
    const currentOrder = () => [...list.children].map(li => li.dataset.id);
    let saveTimer = null;
    function save(now) {
      // keep moves that are out of the game for now at their saved place, after the visible ones
      const visible = currentOrder();
      const rest = ((BASE.studyGuide && BASE.studyGuide.order) || []).filter(id => !visible.includes(id));
      const order = visible.concat(rest);
      // ticks on moves that are out of the game for now are kept too
      const doneNow = [...list.querySelectorAll("li.done")].map(li => li.dataset.id);
      const doneRest = ((BASE.studyGuide && BASE.studyGuide.done) || []).filter(id => !visible.includes(id));
      const done = doneNow.concat(doneRest);
      BASE.studyGuide = { order, done };
      status.textContent = "Saving…";
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        try { await apiCall("PUT", "/api/study-guide", { order, done }); status.textContent = "Saved"; }
        catch (e) { status.textContent = "Couldn't save: " + e.message; }
      }, now ? 0 : 300); // ticks save straight away; re-orders wait a moment so a run of ↑ ↓ clicks saves once
    }

    // tick boxes: mark a move done
    list.addEventListener("change", e => {
      const box = e.target.closest(".sg-check");
      if (!box) return;
      box.closest("li").classList.toggle("done", box.checked);
      document.getElementById("sgProgress").innerHTML = sgProgressHtml(list.querySelectorAll("li.done").length, list.children.length);
      save(true);
    });

    // up / down buttons
    list.addEventListener("click", e => {
      const b = e.target.closest(".sg-move");
      if (!b) return;
      const li = b.closest("li");
      if (b.dataset.dir === "-1" && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
      else if (b.dataset.dir === "1" && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
      else return;
      b.focus();
      save();
    });

    // drag and drop
    let dragging = null;
    list.addEventListener("dragstart", e => {
      dragging = e.target.closest("li");
      if (!dragging) return;
      dragging.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragging.dataset.id);
    });
    list.addEventListener("dragover", e => {
      if (!dragging) return;
      e.preventDefault();
      const over = e.target.closest("li");
      if (!over || over === dragging) return;
      const r = over.getBoundingClientRect();
      list.insertBefore(dragging, e.clientY > r.top + r.height / 2 ? over.nextElementSibling : over);
    });
    list.addEventListener("drop", e => e.preventDefault());
    list.addEventListener("dragend", () => {
      if (!dragging) return;
      dragging.classList.remove("dragging");
      dragging = null;
      save();
    });

    // copy as plain text, one "Move (Position)" per line
    const btn = document.getElementById("sgCopy");
    btn.addEventListener("click", async () => {
      const byId = new Map(studyGuideMoves().map(t => [t.id, t]));
      const text = currentOrder().map(id => byId.get(id)).filter(Boolean).map((t, i) => `${i + 1}. ${studyLine(t)}`).join("\n") + "\n";
      try { await navigator.clipboard.writeText(text); status.textContent = "Copied the list."; }
      catch (e) { status.textContent = "Couldn't copy. Select the list and copy it by hand."; }
    });
  }

  // ---------- to add: BJJ moves that aren't in the wiki yet, for the user to pick from ----------
  // The list and the user's "To add" ticks live in move-ideas.json ({ toAdd: [id, ...], moves: [{ id, name, from, col, note }] }).
  // A move drops off the page once a technique page with the same name or id exists.
  function moveIdeas() {
    const have = new Set([...pages.values()].filter(p => p.kind === "technique").map(p => p.name.trim().toLowerCase()));
    return ((BASE.moveIdeas && BASE.moveIdeas.moves) || [])
      .filter(m => m && m.id && m.name && !pages.has(m.id) && !have.has(m.name.trim().toLowerCase()));
  }

  function viewToAdd() {
    const moves = moveIdeas();
    const ticked = new Set((BASE.moveIdeas && BASE.moveIdeas.toAdd) || []);
    const groups = new Map();
    for (const m of moves) { if (!groups.has(m.from)) groups.set(m.from, []); groups.get(m.from).push(m); }
    const posName = id => (pages.get(id) || { name: id || "Other" }).name;
    return `
      <article class="page ta-page">
        <h1>Moves to add</h1>
        <p class="lead">Common BJJ moves that aren't in the wiki yet, grouped by the position they start from. Tick <strong>To add</strong> on the ones you want added. Ticks save automatically.</p>
        <p class="ta-bar"><strong id="taCount">${moves.filter(m => ticked.has(m.id)).length} of ${moves.length} ticked to add</strong>
          <label class="ta-filter"><input type="checkbox" id="taOnly"> Only show ticked</label>
          <span id="taStatus" class="muted" role="status"></span></p>
        ${moves.length ? "" : `<p class="muted">Every move on the list is in the wiki now.</p>`}
        <div id="taList">${[...groups].map(([from, list]) => `
          <section class="ta-group">
            <h2>${pages.has(from) ? link(from) : esc(posName(from))}</h2>
            <ul class="ta-moves">${list.map(m => `
              <li data-id="${esc(m.id)}" class="sg-${sgCat(m)} sg-${sgKind(m)}${ticked.has(m.id) ? " ticked" : ""}">
                <label class="ta-check"><input type="checkbox"${ticked.has(m.id) ? " checked" : ""} aria-label="To add: ${esc(m.name)}"> To add</label>
                <span class="ta-name"><strong>${esc(m.name)}</strong> <span class="muted">· ${sgKind(m) === "sub" ? "submission" : "transition"}</span>${m.note ? `<br><span class="muted">${esc(m.note)}</span>` : ""}</span>
              </li>`).join("")}
            </ul>
          </section>`).join("")}
        </div>
      </article>`;
  }

  function wireToAdd() {
    const listEl = document.getElementById("taList");
    if (!listEl) return;
    const status = document.getElementById("taStatus");
    const only = document.getElementById("taOnly");
    const showOnly = () => {
      listEl.classList.toggle("ta-only", only.checked);
      listEl.querySelectorAll(".ta-group").forEach(g => { g.hidden = only.checked && !g.querySelector("li.ticked"); });
    };
    only.addEventListener("change", showOnly);
    listEl.addEventListener("change", async e => {
      const box = e.target.closest(".ta-check input");
      if (!box) return;
      box.closest("li").classList.toggle("ticked", box.checked);
      const shown = [...listEl.querySelectorAll("li")];
      const tickedNow = shown.filter(li => li.classList.contains("ticked")).map(li => li.dataset.id);
      document.getElementById("taCount").textContent = `${tickedNow.length} of ${shown.length} ticked to add`;
      showOnly();
      // ticks on moves that have since been added to the wiki stay in the file
      const visible = new Set(shown.map(li => li.dataset.id));
      const toAdd = tickedNow.concat(((BASE.moveIdeas && BASE.moveIdeas.toAdd) || []).filter(id => !visible.has(id)));
      BASE.moveIdeas = Object.assign({}, BASE.moveIdeas, { toAdd });
      status.textContent = "Saving…";
      try { await apiCall("PUT", "/api/move-ideas", { toAdd }); status.textContent = "Saved"; }
      catch (err) { status.textContent = "Couldn't save: " + err.message; }
    });
  }

  // ---------- quiz: multiple-choice questions about the submissions in the current game ----------
  // Questions are built from each submission's own page (position, summary, first key step, defense);
  // wrong answers come from the other submissions in the game. Same source as the Move list (currentGamePicks).
  const QUIZ_TYPES = [
    ["position", "Which position it's done from"],
    ["identify", "Name it from its description"],
    ["step", "Its first key step"],
    ["defense", "How to defend it"]
  ];
  const QUIZ_LAST_KEY = "grapplewiki.quizLast";
  let quizKeyHandler = null;
  function quizSubs() {
    const picks = currentGamePicks();
    return simpleIds().flatMap(pid => picksFor(pid, "sub", picks));
  }
  const shuffle = list => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const firstSentence = s => { const m = String(s || "").match(/^[\s\S]*?[.!?](?=\s|$)/); return (m ? m[0] : String(s || "")).trim(); };
  // hide a move's own name in text about it, so the answer isn't given away
  function maskName(text, t) {
    const base = t.name.replace(/\s*\(.*\)\s*$/, "").trim();
    const re = new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    return String(text).replace(re, "____");
  }
  function quizQuestions(subs, types) {
    const qs = [];
    // the right answer plus up to three different wrong ones, shuffled
    const choices = (answer, pool) => {
      const wrong = shuffle([...new Set(pool.filter(x => x && x !== answer))]).slice(0, 3);
      return wrong.length ? shuffle([answer, ...wrong]) : null;
    };
    const posNames = [...new Set(subs.map(o => (pages.get(o.from) || {}).name).concat(simpleIds().map(id => pages.get(id).name)))];
    subs.forEach(t => {
      const others = subs.filter(o => o.id !== t.id);
      const pos = pages.get(t.from);
      if (types.has("position") && pos) {
        const opts = choices(pos.name, posNames);
        if (opts) qs.push({ t, type: "position", q: `Which position is the <b>${esc(t.name)}</b> done from?`, opts, answer: pos.name });
      }
      if (types.has("identify") && t.summary) {
        const opts = choices(t.name, others.map(o => o.name));
        if (opts) qs.push({ t, type: "identify", q: `Which submission is this?<blockquote>${esc(maskName(t.summary, t))}</blockquote>`, opts, answer: t.name });
      }
      if (types.has("step") && t.steps && t.steps.length) {
        const answer = maskName(t.steps[0], t);
        const opts = choices(answer, others.filter(o => o.steps && o.steps.length).map(o => maskName(o.steps[0], o)));
        if (opts) qs.push({ t, type: "step", q: `What's the first key step of the <b>${esc(t.name)}</b>?`, opts, answer });
      }
      if (types.has("defense") && t.defense) {
        const answer = maskName(firstSentence(t.defense), t);
        const opts = choices(answer, others.filter(o => o.defense).map(o => maskName(firstSentence(o.defense), o)));
        if (opts) qs.push({ t, type: "defense", q: `How do you defend the <b>${esc(t.name)}</b>?`, opts, answer });
      }
    });
    return qs;
  }

  function viewQuiz() {
    const subs = quizSubs();
    if (subs.length < 2) return `<article class="page"><h1>Quiz</h1>
      <p class="lead">The quiz needs at least two submissions in your game. Pick some on the <a href="#/core-game">Game picker</a>.</p></article>`;
    let last = null;
    try { last = JSON.parse(localStorage.getItem(QUIZ_LAST_KEY)); } catch (e) { /* no last score */ }
    return `
      <article class="page quiz-page">
        <h1>Quiz</h1>
        <p class="lead">Multiple-choice questions about the ${subs.length} submissions in your game, written from their own pages.</p>
        <div id="quizBox">
          <form id="quizSetup" class="quiz-setup">
            <fieldset><legend>Ask about</legend>
              ${QUIZ_TYPES.map(([k, label]) => `<label><input type="checkbox" name="type" value="${k}" checked> ${label}</label>`).join("")}
            </fieldset>
            <label>Questions <select name="count">
              <option value="10">10</option><option value="20">20</option><option value="all">All</option>
            </select></label>
            <div class="formbar"><button type="submit" class="btn primary">Start quiz</button>
              ${last ? `<span class="muted">Last time: ${last.score} / ${last.total}</span>` : ""}</div>
          </form>
        </div>
      </article>`;
  }

  function wireQuiz() {
    const box = document.getElementById("quizBox");
    const setup = document.getElementById("quizSetup");
    if (!box || !setup) return;
    let questions = [], i = 0, score = 0, missed = [], answered = false;

    const showQuestion = () => {
      const q = questions[i];
      answered = false;
      box.innerHTML = `
        <div class="quiz-progress muted">Question ${i + 1} of ${questions.length} · Score ${score}</div>
        <div class="quiz-q">${q.q}</div>
        <div class="quiz-opts" role="group" aria-label="Answers">${q.opts.map((o, n) => `
          <button type="button" class="quiz-opt" data-n="${n}"><span class="quiz-key">${n + 1}</span>${esc(o)}</button>`).join("")}
        </div>
        <div class="quiz-feedback" id="quizFeedback" role="status"></div>`;
      box.querySelectorAll(".quiz-opt").forEach(b => b.addEventListener("click", () => answer(Number(b.dataset.n))));
    };

    const answer = n => {
      if (answered) return;
      answered = true;
      const q = questions[i], right = q.opts[n] === q.answer;
      if (right) score++; else missed.push(q);
      box.querySelectorAll(".quiz-opt").forEach((b, k) => {
        b.disabled = true;
        if (q.opts[k] === q.answer) b.classList.add("right");
        else if (k === n) b.classList.add("wrong");
      });
      const last = i === questions.length - 1;
      document.getElementById("quizFeedback").innerHTML = `
        <p><b>${right ? "Correct." : "Not quite."}</b> ${right ? "" : `The answer is: ${esc(q.answer)}. `}Read more on the ${link(q.t.id)} page.</p>
        <button type="button" class="btn primary" id="quizNext">${last ? "See results" : "Next question"}</button>`;
      document.getElementById("quizNext").addEventListener("click", () => { i++; if (i < questions.length) showQuestion(); else showResults(); });
      document.getElementById("quizNext").focus();
    };

    const showResults = () => {
      try { localStorage.setItem(QUIZ_LAST_KEY, JSON.stringify({ score, total: questions.length })); } catch (e) { /* not kept */ }
      const pct = Math.round((score / questions.length) * 100);
      box.innerHTML = `
        <div class="quiz-result"><span class="quiz-score">${score} / ${questions.length}</span> <span class="muted">${pct}%</span></div>
        ${missed.length ? `<h2>To revise</h2><ul class="quiz-missed">${missed.map(q => `<li>${link(q.t.id)}: ${esc(QUIZ_TYPES.find(([k]) => k === q.type)[1].toLowerCase())} <span class="muted">(${esc(q.answer)})</span></li>`).join("")}</ul>`
          : `<p>Perfect score. Every answer was right.</p>`}
        <div class="formbar"><button type="button" class="btn primary" id="quizAgain">New quiz</button></div>`;
      document.getElementById("quizAgain").addEventListener("click", route);
    };

    setup.addEventListener("submit", e => {
      e.preventDefault();
      const f = new FormData(setup);
      const types = new Set(f.getAll("type"));
      if (!types.size) return;
      const all = shuffle(quizQuestions(quizSubs(), types));
      if (!all.length) return;
      const count = f.get("count") === "all" ? all.length : Math.min(all.length, Number(f.get("count")));
      questions = all.slice(0, count);
      i = 0; score = 0; missed = [];
      showQuestion();
    });

    // keys 1-4 answer (one listener at a time, replaced each time the quiz page opens)
    if (quizKeyHandler) document.removeEventListener("keydown", quizKeyHandler);
    const onKey = quizKeyHandler = e => {
      if (!document.getElementById("quizBox")) return;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test((e.target || {}).tagName || "")) return;
      if (!answered && /^[1-4]$/.test(e.key) && box.querySelector(".quiz-opt")) {
        const b = box.querySelector(`.quiz-opt[data-n="${Number(e.key) - 1}"]`);
        if (b) b.click();
      }
    };
    document.addEventListener("keydown", onKey);
  }

  // ---------- editor ----------
  const posOptions = (sel, allowNone) =>
    (allowNone ? `<option value="">— none —</option>` : "") +
    positions.slice().sort((a, b) => a.name.localeCompare(b.name))
      .map(p => `<option value="${p.id}"${p.id === sel ? " selected" : ""}>${esc(p.name)}</option>`).join("");

  // Where a position sits in one of the two home grids ("layout" = full, "simpleLayout" = simplified)
  const LAYOUT_GROUPS = {
    layout: () => BASE.layout,
    simpleLayout: () => mergeGroups(BASE.layout, BASE.simpleLayout || [])
  };
  // the simplified grid may add a group (e.g. "standing") the full grid has in a different place, so offer both sets
  function mergeGroups(a, b) {
    const out = JSON.parse(JSON.stringify(b));
    a.forEach(sec => {
      let t = out.find(x => x.cat === sec.cat);
      if (!t) { t = { cat: sec.cat, groups: [] }; out.push(t); }
      sec.groups.forEach(g => { if (!t.groups.some(x => x.group === g.group)) t.groups.push({ group: g.group, positions: [] }); });
    });
    return out;
  }
  function placementIn(key, id) {
    for (const sec of BASE[key] || []) for (const g of sec.groups) if (g.positions.includes(id)) return sec.cat + "/" + g.group;
    return "";
  }
  function placementOptions(key, id) {
    const cur = id ? placementIn(key, id) : "";
    let html = `<option value="">— not on this grid —</option>`;
    LAYOUT_GROUPS[key]().forEach(sec => sec.groups.forEach(g => {
      const v = sec.cat + "/" + g.group;
      html += `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(sec.cat + " › " + g.group)}</option>`;
    }));
    return html;
  }
  async function savePlacements(id, values) {
    const body = {};
    for (const [key, value] of Object.entries(values)) {
      if (value === placementIn(key, id)) continue;
      const layout = JSON.parse(JSON.stringify(BASE[key] || []));
      layout.forEach(sec => sec.groups.forEach(g => { g.positions = g.positions.filter(x => x !== id); }));
      if (value) {
        const [cat, group] = value.split("/");
        let sec = layout.find(x => x.cat === cat);
        if (!sec) { sec = { cat, groups: [] }; layout.push(sec); }
        let g = sec.groups.find(x => x.group === group);
        if (!g) { g = { group, positions: [] }; sec.groups.push(g); }
        g.positions.push(id);
      }
      body[key] = layout;
    }
    if (!Object.keys(body).length) return;
    Object.assign(BASE, await apiCall("PUT", "/api/layout", body));
    buildIndex();
  }

  function viewEditor(p, isNew, preset) {
    preset = preset || {};
    const kind = isNew ? (preset.kind || "technique") : p.kind;
    p = p || { name: preset.name || "", from: preset.from || "", col: preset.col || "transition", status: "draft", side: "top",
               type: preset.col === "sub" ? "submission" : "transition" };
    const isTech = kind === "technique";
    const isPos = kind === "position";
    return `
      <article class="page">
        <h1>${isNew ? "Create page" : "Editing: " + esc(p.name)}</h1>
        <form id="editForm" class="editor" data-new="${isNew ? 1 : 0}" data-id="${isNew ? "" : p.id}">
          ${isNew ? `<label>Page type
            <select name="kind" id="kindSel">
              <option value="technique"${isTech ? " selected" : ""}>Technique</option>
              <option value="position"${isPos ? " selected" : ""}>Position</option>
              <option value="concept"${kind === "concept" ? " selected" : ""}>Concept</option>
            </select></label>` : ""}
          <label>Name<input name="name" required value="${esc(p.name)}"></label>
          <div class="row tech-only"${isTech ? "" : " hidden"}>
            <label>From position<select name="from">${posOptions(p.from, true)}</select></label>
            <label>To position<select name="to">${posOptions(p.to, true)}</select></label>
          </div>
          <div class="row tech-only"${isTech ? "" : " hidden"}>
            <label>Home column<select name="col">${COLS.map(c => `<option value="${c.key}"${p.col === c.key ? " selected" : ""}>${c.label}</option>`).join("")}</select></label>
            <label>Type<select name="type">${TYPES.map(t => `<option${p.type === t ? " selected" : ""}>${t}</option>`).join("")}</select></label>
            <label>Gi / no-gi<select name="attire">${Object.keys(ATTIRE_LABEL).map(s => `<option value="${s}"${attireOf(p) === s ? " selected" : ""}>${ATTIRE_LABEL[s]}</option>`).join("")}</select></label>
            <label>Status<select name="status">${Object.keys(STATUS_LABEL).map(s => `<option value="${s}"${p.status === s ? " selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}</select></label>
          </div>
          <div class="row pos-only"${isPos ? "" : " hidden"}>
            <label>Side<select name="side">${["top", "bottom", "neutral"].map(s => `<option${p.side === s ? " selected" : ""}>${s}</option>`).join("")}</select></label>
            <label>Other side<select name="counterpart">${posOptions(p.counterpart, true)}</select></label>
            <label>Full grid<select name="placement">${placementOptions("layout", isNew ? "" : p.id)}</select></label>
            <label>Simplified grid<select name="simplePlacement">${placementOptions("simpleLayout", isNew ? "" : p.id)}</select></label>
          </div>
          <label>Summary<textarea name="summary" rows="3">${esc(p.summary || "")}</textarea></label>
          <label>Key steps <small>(one per line)</small><textarea name="steps" rows="5">${esc((p.steps || []).join("\n"))}</textarea></label>
          <label class="pos-only"${isPos ? "" : " hidden"}>Principles <small>("### Heading" lines: Goal, Base and posture, Hands and arms, Frames, Priorities, Common mistakes; then "- bullet" or "1. numbered" lines)</small><textarea name="principles" rows="14">${esc(p.principles || "")}</textarea></label>
          <label class="tech-only"${isTech ? "" : " hidden"}>Detailed breakdown <small>("### Heading" lines, "- bullet" lines, plain paragraphs)</small><textarea name="breakdown" rows="10">${esc(p.breakdown || "")}</textarea></label>
          <label class="tech-only"${isTech ? "" : " hidden"}>Defense <small>(how to stop this move)</small><textarea name="defense" rows="3">${esc(p.defense || "")}</textarea></label>
          <label class="tech-only"${isTech ? "" : " hidden"}>Defense steps <small>(one per line)</small><textarea name="defenseSteps" rows="4">${esc((p.defenseSteps || []).join("\n"))}</textarea></label>
          <label>Images <small>(one per line: ![Caption](images/folder/file.jpg) for your own photos in the images folder${p.name ? ` (this page's folder is ${esc(imageFolder(p))}/; write spaces as %20)` : ""}, ![Caption](https://image-url), or ![Caption](needed) for a photo you still need to find)</small><textarea name="images" rows="3">${esc((p.images || []).join("\n"))}</textarea></label>
          <label>Videos <small>(one URL per line; YouTube links embed)</small><textarea name="video" rows="2">${esc(p.video || "")}</textarea></label>
          <label>Notes <small>(link other pages with [[Page name]])</small><textarea name="notes" rows="6">${esc(p.notes || "")}</textarea></label>
          <p class="form-error" id="formError" role="alert" hidden></p>
          <div class="formbar">
            <button class="btn primary" type="submit">Save</button>
            <a class="btn" href="${isNew ? "#/" : href(p)}">Cancel</a>
            ${isNew ? "" : `<button class="btn danger" type="button" id="deleteBtn">Delete page</button>`}
          </div>
          <p class="muted filehint">${isNew ? "Saving creates a new file in" : "Saves to"} <code>pages/${KIND_DIR[kind]}/${isNew ? "&lt;name&gt;" : esc(p.id)}.md</code></p>
        </form>
      </article>`;
  }

  function wireEditor() {
    const form = document.getElementById("editForm");
    if (!form) return;
    const kindSel = document.getElementById("kindSel");
    if (kindSel) kindSel.addEventListener("change", () => {
      const tech = kindSel.value === "technique";
      form.querySelectorAll(".tech-only").forEach(el => (el.hidden = !tech));
      form.querySelectorAll(".pos-only").forEach(el => (el.hidden = kindSel.value !== "position"));
    });
    const errBox = document.getElementById("formError");
    const showError = msg => { errBox.textContent = msg; errBox.hidden = false; };
    form.addEventListener("submit", async ev => {
      ev.preventDefault();
      const f = new FormData(form);
      const isNew = form.dataset.new === "1";
      const kind = isNew ? f.get("kind") : pages.get(form.dataset.id).kind;
      const rec = {
        name: f.get("name").trim(),
        summary: f.get("summary").trim(),
        steps: f.get("steps").split("\n").map(s => s.trim()).filter(Boolean),
        images: f.get("images").split("\n").map(s => s.trim()).filter(Boolean),
        video: f.get("video").trim(),
        notes: f.get("notes").trim()
      };
      if (kind === "technique") Object.assign(rec, { from: f.get("from") || null, to: f.get("to") || null, col: f.get("col"), type: f.get("type"), attire: f.get("attire"), status: f.get("status"),
        breakdown: f.get("breakdown").trim(), defense: f.get("defense").trim(), defenseSteps: f.get("defenseSteps").split("\n").map(s => s.trim()).filter(Boolean) });
      else if (kind === "position") Object.assign(rec, { side: f.get("side"), counterpart: f.get("counterpart") || null, principles: f.get("principles").trim() });
      if (!isNew && pages.get(form.dataset.id).order !== undefined) rec.order = pages.get(form.dataset.id).order;
      if (!isNew) rec.baseVersion = base.version;
      await saveRec(kind, isNew, rec, f);
    });

    // The page as it was when the editor opened. Saves send its version; if the file has changed since
    // (e.g. photos were added to it), the server refuses and the user chooses what to do.
    let base = form.dataset.new === "1" ? null : JSON.parse(JSON.stringify(pages.get(form.dataset.id)));
    const conflictBox = document.createElement("div");
    conflictBox.className = "conflict"; conflictBox.hidden = true; conflictBox.setAttribute("role", "alert");
    errBox.before(conflictBox);
    const btn = form.querySelector("button[type=submit]");
    const resetBtn = () => { btn.disabled = false; btn.textContent = "Save"; };

    async function saveRec(kind, isNew, rec, f) {
      btn.disabled = true; btn.textContent = "Saving…";
      errBox.hidden = true; conflictBox.hidden = true;
      try {
        const saved = isNew
          ? await apiCall("POST", `/api/pages/${kind}`, rec)
          : await apiCall("PUT", `/api/pages/${kind}/${form.dataset.id}`, rec);
        storePage(kind, saved);
        if (kind === "position") await savePlacements(saved.id, { layout: f.get("placement") || "", simpleLayout: f.get("simplePlacement") || "" });
        location.hash = href(pages.get(saved.id));
      } catch (e) {
        if (e.status === 409 && e.data && e.data.current) return showConflict(kind, rec, e.data.current, f);
        showError("Couldn't save: " + e.message);
        resetBtn();
      }
    }

    function showConflict(kind, rec, cur, f) {
      const norm = v => Array.isArray(v) ? v.map(s => String(s).trim()).filter(Boolean).join("\n") : (v == null ? "" : String(v).trim());
      const fields = Object.keys(rec).filter(k => k !== "baseVersion" && k !== "order");
      const mine = fields.filter(k => norm(rec[k]) !== norm(base[k]));
      const theirs = fields.filter(k => norm(cur[k]) !== norm(base[k]));
      const clash = mine.filter(k => theirs.includes(k) && norm(rec[k]) !== norm(cur[k]));
      const retry = r => { base = cur; r.baseVersion = cur.version; r.order = cur.order ?? r.order; saveRec(kind, false, r, f); };
      if (!theirs.length) return retry(rec); // the file changed, but not in anything the editor shows: just save
      const LABEL = { name: "Name", summary: "Summary", steps: kind === "technique" ? "Key steps" : "Key points", breakdown: "Detailed breakdown",
        defense: "Defense", defenseSteps: "Defense", images: "Images", video: "Video", notes: "Notes", from: "From", to: "To", col: "Column",
        type: "Type", attire: "Attire", status: "Status", side: "Side", counterpart: "Counterpart", principles: "Principles" };
      const names = ks => [...new Set(ks.map(k => LABEL[k] || k))].join(", ");
      conflictBox.innerHTML = `
        <p><strong>⚠ This page has changed in its file since you opened the editor.</strong>
          Saving now would undo those changes.</p>
        <ul>
          <li>Changed in the file: <strong>${esc(names(theirs))}</strong></li>
          <li>Changed by you: <strong>${esc(mine.length ? names(mine) : "nothing")}</strong></li>
        </ul>
        ${clash.length ? `<p>You both changed <strong>${esc(names(clash))}</strong>, so they can't be combined. Copy anything you want to keep from the boxes below before loading the newer version.</p>` : ""}
        <div class="actions">
          ${clash.length ? "" : `<button type="button" class="btn primary" data-act="combine">Combine: keep both changes</button>`}
          <button type="button" class="btn" data-act="mine">Save mine anyway (undo the file's changes)</button>
          <button type="button" class="btn" data-act="theirs">Load the newer version (lose my changes)</button>
          <button type="button" class="btn" data-act="cancel">Keep editing</button>
        </div>`;
      conflictBox.hidden = false;
      conflictBox.scrollIntoView({ block: "center" });
      conflictBox.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => {
        const act = b.dataset.act;
        if (act === "combine") {
          const merged = Object.assign({}, rec);
          fields.forEach(k => { merged[k] = mine.includes(k) ? rec[k] : cur[k]; });
          retry(merged);
        } else if (act === "mine") retry(Object.assign({}, rec));
        else if (act === "theirs") { storePage(kind, cur); route(); }
        else { conflictBox.hidden = true; resetBtn(); }
      }));
    }
    const del = document.getElementById("deleteBtn");
    if (del) del.addEventListener("click", async () => {
      const p = pages.get(form.dataset.id);
      const refs = techniques.filter(t => t.from === p.id || t.to === p.id).length;
      const warn = refs ? `\n\n${refs} other page(s) refer to it and will show a broken link.` : "";
      if (!confirm(`Delete "${p.name}"? This removes pages/${KIND_DIR[p.kind]}/${p.id}.md.${warn}`)) return;
      try {
        await apiCall("DELETE", `/api/pages/${p.kind}/${p.id}`);
        if (p.kind === "position") BASE.layout.concat(BASE.simpleLayout || []).forEach(sec => sec.groups.forEach(g => { g.positions = g.positions.filter(x => x !== p.id); }));
        storePage(p.kind, null, p.id);
        location.hash = "#/";
      } catch (e) { showError("Couldn't delete: " + e.message); }
    });
  }

  // ---------- router ----------
  function route() {
    const [path, query] = (location.hash.slice(1) || "/").split("?");
    const params = new URLSearchParams(query || "");
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[1] && ALIASES[parts[1]]) { location.replace("#/" + parts[0] + "/" + ALIASES[parts[1]]); return; }
    let html, title = "GrappleWiki";

    if (parts.length === 0) html = viewHome();
    else if (parts[0] === "p" || parts[0] === "t" || parts[0] === "c") {
      const p = pages.get(parts[1]);
      if (p) { html = p.kind === "position" ? viewPosition(p) : p.kind === "concept" ? viewConcept(p) : viewTechnique(p); title = p.name + " · GrappleWiki"; }
    }
    else if (parts[0] === "core-game") { html = viewCoreGame(); title = "Game picker · GrappleWiki"; }
    else if (parts[0] === "flow") { html = viewFlow(); title = "Flow chart · GrappleWiki"; }
    else if (parts[0] === "your-game") { html = viewYourGame(); title = "Your game · GrappleWiki"; }
    else if (parts[0] === "move-list") { html = viewMoveList(); title = "Move list · GrappleWiki"; }
    else if (parts[0] === "study-guide") { html = viewStudyGuide(); title = "Study guide · GrappleWiki"; }
    else if (parts[0] === "quiz") { html = viewQuiz(); title = "Quiz · GrappleWiki"; }
    else if (parts[0] === "to-add") { html = viewToAdd(); title = "Moves to add · GrappleWiki"; }
    else if (parts[0] === "all") { html = viewAll(); title = "All pages · GrappleWiki"; }
    else if (parts[0] === "wanted") { html = viewWanted(); title = "Wanted pages · GrappleWiki"; }
    else if (parts[0] === "search") { html = viewSearch(params.get("q") || ""); title = "Search · GrappleWiki"; }
    else if (parts[0] === "edit" && pages.get(parts[1])) { html = viewEditor(pages.get(parts[1]), false); title = "Edit · GrappleWiki"; }
    else if (parts[0] === "new") {
      html = viewEditor(null, true, { name: params.get("name") || "", from: params.get("from") || "", col: params.get("col") || "" });
      title = "New page · GrappleWiki";
    }
    if (!html) html = `<article class="page"><h1>Page not found</h1><p><a href="#/">Back to home</a></p></article>`;

    app.innerHTML = html;
    document.title = title;
    wireEditor();
    wireStatusPicker();
    app.classList.toggle("wide", parts[0] === "flow" || parts[0] === "core-game");
    if (parts[0] === "flow") wireFlow(params.get("node"));
    if (parts[0] === "core-game") wireCoreGame();
    if (parts[0] === "move-list") wireMoveList();
    if (parts[0] === "study-guide") wireStudyGuide();
    if (parts[0] === "quiz") wireQuiz();
    if (parts[0] === "to-add") wireToAdd();
    if (parts[0] === "your-game") {
      wireYourGameChart();
      const printBtn = document.getElementById("ygPrint");
      if (printBtn) printBtn.addEventListener("click", () => window.print());
      // the at-a-glance table jumps to each position's details without changing the page address
      document.querySelectorAll("[data-jump]").forEach(a => a.addEventListener("click", e => {
        e.preventDefault();
        const el = document.getElementById(a.dataset.jump);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }));
    }
    document.querySelectorAll(".viewtoggle button, .stats-table button[data-view]").forEach(b => b.addEventListener("click", () => setHomeView(b.dataset.view)));
    const markBox = document.getElementById("markCore");
    if (markBox) markBox.addEventListener("change", () => setMarkCore(markBox.checked));
    document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("active", a.getAttribute("href") === "#/" + (parts[0] || "")));
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", route);

  // ---------- image viewer ----------
  // Clicking a page image opens it large; arrows (buttons or keys) step through that page's images.
  const viewer = document.createElement("dialog");
  viewer.className = "lightbox";
  viewer.setAttribute("aria-label", "Image viewer");
  viewer.innerHTML = `
    <button type="button" class="lb-close" aria-label="Close">×</button>
    <button type="button" class="lb-nav lb-prev" aria-label="Previous image">‹</button>
    <figure><img alt=""><figcaption></figcaption></figure>
    <button type="button" class="lb-nav lb-next" aria-label="Next image">›</button>
    <div class="lb-count" aria-live="polite"></div>`;
  document.body.appendChild(viewer);
  let lbItems = [], lbIndex = 0;
  function lbShow(i) {
    lbIndex = (i + lbItems.length) % lbItems.length;
    const it = lbItems[lbIndex];
    const img = viewer.querySelector("img");
    img.src = it.src; img.alt = it.alt;
    viewer.querySelector("figcaption").innerHTML = it.caption;
    viewer.querySelector(".lb-count").textContent = lbItems.length > 1 ? `${lbIndex + 1} / ${lbItems.length}` : "";
    viewer.querySelectorAll(".lb-nav").forEach(b => (b.hidden = lbItems.length < 2));
  }
  document.addEventListener("click", e => {
    const a = e.target.closest(".gallery a");
    if (!a) return;
    e.preventDefault();
    const figs = [...a.closest(".gallery").querySelectorAll("figure:not(.needed)")];
    lbItems = figs.map(f => ({ src: f.querySelector("img").src, alt: f.querySelector("img").alt, caption: f.querySelector("figcaption") ? f.querySelector("figcaption").innerHTML : "" }));
    lbShow(figs.indexOf(a.closest("figure")));
    viewer.showModal();
  });
  viewer.querySelector(".lb-prev").addEventListener("click", () => lbShow(lbIndex - 1));
  viewer.querySelector(".lb-next").addEventListener("click", () => lbShow(lbIndex + 1));
  viewer.querySelector(".lb-close").addEventListener("click", () => viewer.close());
  viewer.addEventListener("click", e => { if (e.target === viewer) viewer.close(); }); // click the backdrop
  viewer.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft") { e.preventDefault(); lbShow(lbIndex - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); lbShow(lbIndex + 1); }
  });
  window.addEventListener("hashchange", () => viewer.open && viewer.close());

  // ---------- search / import / export ----------
  document.getElementById("searchForm").addEventListener("submit", e => {
    e.preventDefault();
    const q = document.getElementById("searchInput").value.trim();
    if (!q) return;
    const exact = findByName(q);
    location.hash = exact ? href(exact) : "#/search?q=" + encodeURIComponent(q);
  });
  // ---------- edits saved in this browser before pages became files ----------
  function oldBrowserEdits() {
    const get = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
    return { edits: get(OLD_EDITS_KEY), custom: get(OLD_CUSTOM_KEY) };
  }
  function showOldEditsBanner() {
    const old = oldBrowserEdits();
    const n = Object.keys(old.edits).length + Object.keys(old.custom).length;
    if (!n) return;
    const bar = document.createElement("div");
    bar.className = "banner";
    bar.innerHTML = `This browser has ${n} edit(s) from before pages were saved as files. <button class="btn" type="button">Save them to files</button>`;
    document.body.insertBefore(bar, app);
    bar.querySelector("button").addEventListener("click", async () => {
      const fix = r => { ["from", "to", "counterpart"].forEach(k => { if (r[k]) r[k] = A(r[k]); }); return r; };
      try {
        for (const [oldId, rec] of Object.entries(old.edits)) {
          const p = pages.get(A(oldId));
          if (p) storePage(p.kind, await apiCall("PUT", `/api/pages/${p.kind}/${p.id}`, Object.assign({}, p, fix(rec))));
        }
        for (const rec of Object.values(old.custom)) {
          const kind = rec.kind || "technique";
          storePage(kind, await apiCall("POST", `/api/pages/${kind}`, fix(rec)));
        }
        localStorage.removeItem(OLD_EDITS_KEY); localStorage.removeItem(OLD_CUSTOM_KEY);
        bar.textContent = "Saved. Your earlier browser edits are now in the page files.";
        route();
      } catch (e) { alert("Couldn't save: " + e.message); }
    });
  }

  // ---------- start ----------
  loadWiki().then(() => { showOldEditsBanner(); route(); }).catch(err => {
    app.innerHTML = `<article class="page"><h1>Can't reach the wiki server</h1>
      <p>GrappleWiki saves pages as files, so it needs its small local server. In the project folder run:</p>
      <pre><code>node server.js</code></pre>
      <p>then open <a href="http://localhost:8417">http://localhost:8417</a>.</p>
      <p class="muted">${esc(err.message)}</p></article>`;
  });
})();
