// GrappleWiki local server.
// Serves the wiki and saves edits made in the browser to the page files in ./pages.
// Usage:  node server.js        (then open http://localhost:8417)
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { KINDS, HEADER_FIELDS, ID_RE, LOCAL_IMAGE_RE, parsePage, serializePage } = require("./pagefile");

const ROOT = __dirname;
const PAGES_DIR = path.join(ROOT, "pages");
const IMAGES_DIR = path.join(ROOT, "images"); // your own photos, shown on pages as images/<file>
const IMAGE_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" };
const WIKI_FILE = path.join(ROOT, "wiki.json");
const CORE_GAME_FILE = path.join(ROOT, "core-game.json"); // the game built on the Core game page
const STUDY_GUIDE_FILE = path.join(ROOT, "study-guide.json"); // the order of moves on the Study guide page
const MOVE_IDEAS_FILE = path.join(ROOT, "move-ideas.json"); // moves not in the wiki yet, for the To add page
const PORT = Number(process.env.PORT) || 8417;
const HOST = process.env.HOST || "127.0.0.1"; // only reachable from this computer
const STATIC = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/vendor/elk.bundled.js": ["vendor/elk.bundled.js", "text/javascript; charset=utf-8"], // chart layout library (elkjs 0.9.3, EPL-2.0)
  "/styles.css": ["styles.css", "text/css; charset=utf-8"]
};
const MAX_BODY = 512 * 1024;
const LAYOUT_KEYS = ["layout", "simpleLayout"]; // full and simplified home grids

// ---------- files ----------
const kindDir = kind => path.join(PAGES_DIR, KINDS[kind]);
const pageFile = (kind, id) => path.join(kindDir(kind), id + ".md");

function writeFileAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, file);
}

function readCoreGame() {
  try { return Object.assign(JSON.parse(fs.readFileSync(CORE_GAME_FILE, "utf8")), { saved: true }); }
  catch (e) { return { picks: {}, saved: false }; }
}

function readStudyGuide() {
  try {
    const d = JSON.parse(fs.readFileSync(STUDY_GUIDE_FILE, "utf8"));
    return { order: Array.isArray(d.order) ? d.order : [], done: Array.isArray(d.done) ? d.done : [] };
  }
  catch (e) { return { order: [], done: [] }; }
}

function readMoveIdeas() {
  try {
    const d = JSON.parse(fs.readFileSync(MOVE_IDEAS_FILE, "utf8"));
    return { toAdd: Array.isArray(d.toAdd) ? d.toAdd : [], moves: Array.isArray(d.moves) ? d.moves : [] };
  }
  catch (e) { return { toAdd: [], moves: [] }; }
}

function readWikiJson() {
  try { return JSON.parse(fs.readFileSync(WIKI_FILE, "utf8")); }
  catch (e) { return { layout: [], aliases: {}, wanted: [] }; }
}
function writeWikiJson(data) { writeFileAtomic(WIKI_FILE, JSON.stringify(data, null, 2) + "\n"); }

// A page's version: a short hash of its file. The browser sends back the version it loaded when it saves, so a
// save made from an out-of-date copy (e.g. an editor opened before photos were added to the file) is refused.
const versionOf = text => crypto.createHash("sha1").update(text).digest("hex").slice(0, 12);

function readAllPages() {
  const out = { positions: [], techniques: [], concepts: [] };
  for (const [kind, dir] of Object.entries(KINDS)) {
    let files = [];
    try { files = fs.readdirSync(kindDir(kind)); } catch (e) { continue; }
    files.filter(f => f.endsWith(".md")).sort().forEach(f => {
      const id = f.slice(0, -3);
      if (!ID_RE.test(id)) return;
      try {
        const text = fs.readFileSync(path.join(kindDir(kind), f), "utf8");
        out[dir].push(Object.assign(parsePage(text), { id, version: versionOf(text) }));
      } catch (e) {
        console.warn(`Skipping ${dir}/${f}: ${e.message}`);
      }
    });
  }
  return out;
}

function findPage(id) {
  for (const kind of Object.keys(KINDS)) if (fs.existsSync(pageFile(kind, id))) return kind;
  return null;
}

// Keep only known fields with sane types.
function clean(kind, input) {
  const str = v => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
  const idOrNull = v => (typeof v === "string" && ID_RE.test(v) ? v : null);
  const page = {
    name: str(input.name).replace(/\s+/g, " ").slice(0, 200),
    summary: str(input.summary),
    steps: Array.isArray(input.steps) ? input.steps.map(s => str(s).replace(/\s*\n\s*/g, " ")).filter(Boolean) : [],
    // "![Caption](https://...)", "![Caption](images/file.jpg)" or "![Caption](needed)" lines; anything else is dropped
    images: Array.isArray(input.images) ? input.images.map(s => str(s).replace(/\s*\n\s*/g, " ")).filter(s => {
      const m = s.match(/^!\[.*\]\(([^\s)]+)\)$/); // the caption may hold [[Page]] links
      return !!m && (/^https?:\/\/\S+$/.test(m[1]) || LOCAL_IMAGE_RE.test(m[1]) || m[1] === "needed"); // "needed": a placeholder
    }) : [],
    // one or more video URLs, one per line
    video: str(input.video).split(/\s+/).filter(u => /^https?:\/\/\S+$/.test(u)).slice(0, 5).join("\n"),
    notes: str(input.notes)
  };
  if (kind === "position") {
    page.side = ["top", "bottom", "neutral"].includes(input.side) ? input.side : "neutral";
    page.counterpart = idOrNull(input.counterpart);
    // how to play the position: "### Heading" lines, "- bullet" and "1. numbered" lines
    page.principles = str(input.principles).replace(/\r\n/g, "\n");
  }
  if (kind === "technique") {
    page.from = idOrNull(input.from);
    page.to = idOrNull(input.to);
    page.col = input.col === "sub" ? "sub" : "transition";
    page.type = str(input.type).toLowerCase().slice(0, 40) || null;
    page.attire = ["gi", "no-gi", "both"].includes(input.attire) ? input.attire : "both";
    page.status = ["learnt", "complete", "review"].includes(input.status) ? input.status : "draft";
    // how to stop this move: a paragraph plus optional steps, shown on this page
    page.defense = str(input.defense);
    page.breakdown = str(input.breakdown).replace(/\r\n/g, "\n");
    page.defenseSteps = Array.isArray(input.defenseSteps) ? input.defenseSteps.map(s => str(s).replace(/\s*\n\s*/g, " ")).filter(Boolean) : [];
  }
  if (kind !== "position" && Number.isFinite(Number(input.order)) && input.order !== null && input.order !== "") page.order = Math.round(Number(input.order));
  if (!page.name) throw new HttpError(400, "A page needs a name.");
  return page;
}

function slugify(s) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "page";
}

function nextOrder(kind) {
  if (kind === "position") return undefined;
  const list = readAllPages()[KINDS[kind]];
  return list.reduce((m, p) => Math.max(m, Number(p.order) || 0), 0) + 10;
}

// ---------- http helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function send(res, status, body, type) {
  const isJson = typeof body !== "string" && !Buffer.isBuffer(body);
  res.writeHead(status, {
    "Content-Type": isJson ? "application/json; charset=utf-8" : type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, "Request too large.")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch (e) { reject(new HttpError(400, "Invalid JSON.")); }
    });
    req.on("error", reject);
  });
}

// Writes must come from the wiki page itself, not from another website.
function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const host = req.headers.host;
  if (origin !== `http://${host}`) throw new HttpError(403, "Cross-origin request refused.");
}

// ---------- api ----------
async function api(req, res, parts) {
  // GET /api/wiki  -> everything the app needs
  if (req.method === "GET" && parts[0] === "wiki" && parts.length === 1) {
    return send(res, 200, Object.assign(readAllPages(), readWikiJson(), { coreGame: readCoreGame(), studyGuide: readStudyGuide(), moveIdeas: readMoveIdeas() }));
  }

  // PUT /api/core-game  -> save the Core game picks: { picks: { positionId: { subs: [id, ...], transitions: [id, ...] } } }
  if (req.method === "PUT" && parts[0] === "core-game" && parts.length === 1) {
    checkOrigin(req);
    const body = await readBody(req);
    if (!body.picks || typeof body.picks !== "object") throw new HttpError(400, "Send picks as an object.");
    const ids = list => (Array.isArray(list) ? [...new Set(list.slice(0, 200).filter(v => typeof v === "string" && ID_RE.test(v)))] : []);
    const picks = {};
    for (const [pos, pick] of Object.entries(body.picks)) {
      if (!ID_RE.test(pos) || !pick) continue;
      // an empty list is kept, so a cleared position stays cleared (and isn't pre-filled again)
      const entry = {};
      if (Array.isArray(pick.subs)) entry.subs = ids(pick.subs);
      if (Array.isArray(pick.transitions)) entry.transitions = ids(pick.transitions);
      if (Object.keys(entry).length) picks[pos] = entry;
    }
    writeFileAtomic(CORE_GAME_FILE, JSON.stringify({ picks }, null, 2) + "\n");
    return send(res, 200, { picks });
  }

  // PUT /api/study-guide  -> save the Study guide: { order: [techniqueId, ...], done: [techniqueId, ...] }
  // (either list may be left out to keep what's saved)
  if (req.method === "PUT" && parts[0] === "study-guide" && parts.length === 1) {
    checkOrigin(req);
    const body = await readBody(req);
    if ((body.order !== undefined && !Array.isArray(body.order)) || (body.done !== undefined && !Array.isArray(body.done)) || (!body.order && !body.done)) {
      throw new HttpError(400, "Send order and/or done as arrays.");
    }
    const ids = list => [...new Set(list.slice(0, 1000).filter(v => typeof v === "string" && ID_RE.test(v)))];
    const saved = readStudyGuide();
    const out = { order: body.order ? ids(body.order) : saved.order, done: body.done ? ids(body.done) : saved.done };
    writeFileAtomic(STUDY_GUIDE_FILE, JSON.stringify(out, null, 2) + "\n");
    return send(res, 200, out);
  }

  // PUT /api/move-ideas  -> save which moves on the To add page are ticked: { toAdd: [id, ...] }
  // (only the ticks change; the list of moves itself is edited in move-ideas.json)
  if (req.method === "PUT" && parts[0] === "move-ideas" && parts.length === 1) {
    checkOrigin(req);
    const body = await readBody(req);
    if (!Array.isArray(body.toAdd)) throw new HttpError(400, "Send toAdd as an array.");
    const saved = readMoveIdeas();
    const known = new Set(saved.moves.map(m => m && m.id));
    const toAdd = [...new Set(body.toAdd.filter(v => typeof v === "string" && known.has(v)))];
    writeFileAtomic(MOVE_IDEAS_FILE, JSON.stringify({ toAdd, moves: saved.moves }, null, 2) + "\n");
    return send(res, 200, { toAdd });
  }

  if (req.method !== "GET") checkOrigin(req);

  // PUT /api/layout  -> update the full grid ("layout") and/or the simplified grid ("simpleLayout")
  if (req.method === "PUT" && parts[0] === "layout" && parts.length === 1) {
    const body = await readBody(req);
    const keys = LAYOUT_KEYS.filter(k => body[k] !== undefined);
    if (!keys.length || keys.some(k => !Array.isArray(body[k]))) throw new HttpError(400, "Send layout and/or simpleLayout as arrays.");
    const wiki = readWikiJson();
    const out = {};
    keys.forEach(k => {
      out[k] = wiki[k] = body[k].map(s => ({
        cat: String(s.cat), groups: (s.groups || []).map(g => ({
          group: String(g.group), positions: (g.positions || []).filter(id => ID_RE.test(id))
        }))
      }));
    });
    writeWikiJson(wiki);
    return send(res, 200, out);
  }

  if (parts[0] !== "pages") throw new HttpError(404, "Not found.");
  const kind = parts[1];
  if (!KINDS[kind]) throw new HttpError(400, "Unknown page type.");

  // POST /api/pages/:kind  -> create
  if (req.method === "POST" && parts.length === 2) {
    const page = clean(kind, await readBody(req));
    let id = slugify(page.name), n = 2;
    while (findPage(id)) id = `${slugify(page.name)}-${n++}`;
    if (kind !== "position" && page.order === undefined) page.order = nextOrder(kind);
    const text = serializePage(kind, page);
    writeFileAtomic(pageFile(kind, id), text);
    console.log(`created ${KINDS[kind]}/${id}.md`);
    return send(res, 201, Object.assign(page, { id, version: versionOf(text) }));
  }

  const id = parts[2];
  if (parts.length !== 3 || !ID_RE.test(id)) throw new HttpError(400, "Bad page id.");
  const file = pageFile(kind, id);
  if (!fs.existsSync(file)) throw new HttpError(404, "No such page.");

  // PUT /api/pages/:kind/:id  -> save
  // Send "baseVersion" (the version the browser loaded) to have the save refused with 409 if the file has changed
  // since; the reply then carries the file's current copy as "current" so the browser can let the user choose.
  if (req.method === "PUT") {
    const before = fs.readFileSync(file, "utf8");
    const existing = parsePage(before);
    const body = await readBody(req);
    if (body.baseVersion !== undefined && body.baseVersion !== versionOf(before)) {
      return send(res, 409, {
        error: "This page has changed in its file since you loaded it.",
        conflict: true,
        current: Object.assign(existing, { id, version: versionOf(before) })
      });
    }
    const page = clean(kind, body);
    if (kind !== "position" && page.order === undefined && existing.order !== undefined) page.order = existing.order;
    const text = serializePage(kind, page);
    writeFileAtomic(file, text);
    console.log(`saved ${KINDS[kind]}/${id}.md`);
    return send(res, 200, Object.assign(page, { id, version: versionOf(text) }));
  }

  // DELETE /api/pages/:kind/:id
  if (req.method === "DELETE") {
    fs.unlinkSync(file);
    if (kind === "position") {
      const wiki = readWikiJson();
      LAYOUT_KEYS.forEach(k => (wiki[k] || []).forEach(s => s.groups.forEach(g => { g.positions = g.positions.filter(p => p !== id); })));
      writeWikiJson(wiki);
    }
    console.log(`deleted ${KINDS[kind]}/${id}.md`);
    return send(res, 200, { deleted: id });
  }

  throw new HttpError(405, "Method not allowed.");
}

// GET /images/... -> a photo from the images folder (only image files, never outside the folder)
function serveImage(req, res, rel) {
  if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed.");
  if (!LOCAL_IMAGE_RE.test(rel)) throw new HttpError(404, "Not found.");
  const file = path.resolve(ROOT, decodeURIComponent(rel));
  if (!file.startsWith(IMAGES_DIR + path.sep)) throw new HttpError(404, "Not found.");
  let data;
  try { data = fs.readFileSync(file); } catch (e) { throw new HttpError(404, "Not found."); }
  return send(res, 200, data, IMAGE_TYPES[path.extname(file).toLowerCase()]);
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      const parts = url.pathname.slice(5).split("/").filter(Boolean).map(decodeURIComponent);
      return await api(req, res, parts);
    }
    if (url.pathname.startsWith("/images/")) return serveImage(req, res, url.pathname.slice(1));
    const entry = STATIC[url.pathname];
    if (!entry || (req.method !== "GET" && req.method !== "HEAD")) throw new HttpError(404, "Not found.");
    return send(res, 200, fs.readFileSync(path.join(ROOT, entry[0])), entry[1]);
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? "Server error." : e.message });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`GrappleWiki running at http://localhost:${PORT}`);
    console.log(`Pages are read from and saved to ${PAGES_DIR}`);
    console.log(`Your own photos go in ${IMAGES_DIR}`);
  });
}

module.exports = { server, readAllPages };
