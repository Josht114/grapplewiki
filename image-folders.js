// Puts every page's photos in a folder named after the page, and fixes the photo paths on the pages to match:
//
//   images/<Top|Bottom>/<Position>/          a top or bottom position's own photos, named without "Top"/"Bottom",
//                                            e.g. images/Bottom/Side control/ for Bottom side control,
//                                            images/Bottom/Half guard (deep half)/ for Bottom half guard (deep half)
//   images/<Neutral position>/               a neutral position's own photos, e.g. images/Standing/, images/50-50/
//   <position's folder>/<Move name>/         a move's photos, under the position it starts from (its "from"),
//                                            e.g. images/Bottom/Side control/Side control escape (frame & shrimp)/
//   images/Concepts/<Concept name>/          a concept's photos
//
// Run it after adding, renaming, moving or deleting a page:   node image-folders.js
// Add --dry-run to only print what it would do.
//
// What it does:
// - creates the folder (with a .gitkeep) for every page that doesn't have one;
// - moves each photo a page links to into that page's folder, and rewrites the link on the page;
// - moves any other photos from an old folder named after the page's id (the earlier layout) into the new folder;
// - removes folders left empty (nothing but .gitkeep) that no page uses any more;
// - leaves alone, and lists, any photo no page links to that is outside its page's folder.
// It never deletes a photo.

const fs = require("fs");
const path = require("path");
const { KINDS, LOCAL_IMAGE_RE, parsePage } = require("./pagefile");

const ROOT = __dirname;
const IMAGES = path.join(ROOT, "images");
const DRY = process.argv.includes("--dry-run");
const same = (a, b) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

// A folder name from a page name: characters Windows doesn't allow in names become "-".
// app.js has the same rule (folderName / imageFolder); keep the two the same.
const folderName = name => String(name).replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "");
// One path segment as written on a page: spaces as %20, and & ' ( ) , encoded too (so the Markdown link stays valid).
const encodeSeg = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const toUrl = file => "images/" + path.relative(IMAGES, file).split(path.sep).map(encodeSeg).join("/");

// ---- read every page ----
const pages = [];
for (const [kind, dir] of Object.entries(KINDS)) {
  for (const f of fs.readdirSync(path.join(ROOT, "pages", dir)).filter(f => f.endsWith(".md"))) {
    const file = path.join(ROOT, "pages", dir, f);
    const text = fs.readFileSync(file, "utf8");
    pages.push(Object.assign(parsePage(text), { kind, id: f.slice(0, -3), file, text }));
  }
}
const byId = new Map(pages.map(p => [p.id, p]));
// A position's folder: images/Top/<name without "Top ">, images/Bottom/<name without "Bottom ">, or for a
// neutral position images/<name>. app.js has the same rule (positionFolder / imageFolder); keep the two the same.
function positionFolder(pos) {
  const side = pos.side === "top" ? "Top" : pos.side === "bottom" ? "Bottom" : null;
  if (!side) return [folderName(pos.name)];
  let rest = String(pos.name).replace(new RegExp("^" + side + "\\s+", "i"), "");
  rest = rest.charAt(0).toUpperCase() + rest.slice(1);
  return [side, folderName(rest)];
}
function folderOf(p) {
  if (p.kind === "concept") return path.join(IMAGES, "Concepts", folderName(p.name));
  if (p.kind === "position") return path.join(IMAGES, ...positionFolder(p));
  const from = byId.get(p.from);
  return path.join(IMAGES, ...(from ? positionFolder(from) : [folderName(p.from || "Other")]), folderName(p.name));
}

// ---- plan the moves ----
const problems = [];
const moves = new Map();          // source file -> destination file
const claimed = new Map();        // destination file (lower-case on Windows) -> source file
function planMove(src, dest) {
  if (same(src, dest) || moves.has(src)) return;
  const key = process.platform === "win32" ? dest.toLowerCase() : dest;
  if (claimed.has(key) || (fs.existsSync(dest) && !same(fs.realpathSync(dest), fs.realpathSync(src)))) {
    problems.push(`Two photos would end up as ${path.relative(ROOT, dest)} (one is ${path.relative(ROOT, src)}). Rename one and run again.`);
    return;
  }
  claimed.set(key, src);
  moves.set(src, dest);
}
const targets = new Set();
for (const p of pages) {
  const folder = folderOf(p);
  p.folder = folder;
  targets.add(folder);
  p.links = [];
  for (const line of p.images || []) {
    const m = line.match(/^!\[.*\]\((\S+?)\)$/); // the caption may hold [[Page]] links
    if (!m || !LOCAL_IMAGE_RE.test(m[1])) continue;
    const src = path.resolve(ROOT, decodeURIComponent(m[1]));
    if (!fs.existsSync(src)) { problems.push(`${p.id}: photo not found: ${m[1]}`); continue; }
    p.links.push({ url: m[1], src });
    planMove(src, path.join(folder, path.basename(src)));
  }
  // photos still in the old folder named after the page's id
  const legacy = path.join(IMAGES, p.id);
  if (!same(legacy, folder) && fs.existsSync(legacy) && fs.statSync(legacy).isDirectory()) {
    for (const f of fs.readdirSync(legacy)) {
      const src = path.join(legacy, f);
      if (f !== ".gitkeep" && fs.statSync(src).isFile()) planMove(src, path.join(folder, f));
    }
  }
}
if (problems.length) {
  console.error("Nothing was changed:\n- " + problems.join("\n- "));
  process.exit(1);
}

// ---- do it ----
let made = 0, rewritten = 0;
// a folder whose name differs only in capitals (e.g. "standing" for "Standing"): Windows treats them as the same
// folder, so rename it (by way of a temporary name) to get the capitals right
for (const folder of targets) {
  let dir = IMAGES;
  for (const seg of path.relative(IMAGES, folder).split(path.sep)) {
    const found = fs.existsSync(dir) ? fs.readdirSync(dir).find(n => n.toLowerCase() === seg.toLowerCase()) : null;
    if (found && found !== seg) {
      console.log(`rename  ${path.relative(ROOT, path.join(dir, found))} -> ${seg}`);
      if (!DRY) { const tmp = path.join(dir, seg + ".renaming"); fs.renameSync(path.join(dir, found), tmp); fs.renameSync(tmp, path.join(dir, seg)); }
    }
    dir = path.join(dir, seg);
  }
}
for (const folder of targets) {
  const keep = path.join(folder, ".gitkeep");
  if (!fs.existsSync(keep)) {
    made++;
    if (!DRY) { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(keep, ""); }
  }
}
for (const [src, dest] of moves) {
  console.log(`move  ${path.relative(ROOT, src)}\n   -> ${path.relative(ROOT, dest)}`);
  if (!DRY) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.renameSync(src, dest); }
}
for (const p of pages) {
  let text = p.text;
  for (const { url, src } of p.links) {
    const newUrl = toUrl(moves.get(src) || src);
    if (newUrl === url) continue;
    if (!LOCAL_IMAGE_RE.test(newUrl)) { console.warn(`${p.id}: ${newUrl} has a character page links can't use; rename the photo.`); continue; }
    text = text.split("](" + url + ")").join("](" + newUrl + ")");
  }
  if (text !== p.text) {
    rewritten++;
    if (!DRY) fs.writeFileSync(p.file, text);
  }
}

// ---- tidy up: remove folders no page uses that hold nothing but .gitkeep; list stray photos ----
const isTarget = dir => [...targets].some(t => same(t, dir) || same(t.slice(0, dir.length + 1), dir + path.sep));
const strays = [];
let removed = 0;
function tidy(dir) {
  let empty = true;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!tidy(full)) empty = false; }
    else if (e.name !== ".gitkeep") {
      empty = false;
      if (dir !== IMAGES && !isTarget(dir) && !moves.has(full)) strays.push(path.relative(ROOT, full));
    }
  }
  if (dir !== IMAGES && empty && !isTarget(dir)) {
    removed++;
    if (!DRY) fs.rmSync(dir, { recursive: true });
    return true;
  }
  return empty && !isTarget(dir);
}
tidy(IMAGES);

console.log(`${DRY ? "Would move" : "Moved"} ${moves.size} photo(s), ${DRY ? "would update" : "updated"} ${rewritten} page(s), ` +
  `${DRY ? "would create" : "created"} ${made} folder(s), ${DRY ? "would remove" : "removed"} ${removed} empty folder(s).`);
if (strays.length) console.log("Photos outside their page's folder that no page links to (left where they are):\n- " + strays.join("\n- "));
