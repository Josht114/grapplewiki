// Combines Study guide changes made on this computer with the copy just pulled from GitHub.
// Used by setup.bat, which sets the local study-guide.json aside, pulls, then runs:
//
//   node study-guide-merge.js <copy from before the pull> <local copy>
//
// It writes study-guide.json from three versions:
//   - base:   the file as last committed here (before the pull)
//   - local:  your unsaved changes on this computer
//   - pulled: the file now in study-guide.json, from GitHub
// Ticks: the pulled ticks, plus any you ticked here, minus any you unticked here.
// Order: your order if you re-ordered here (with moves only GitHub has added at the end),
//        otherwise the pulled order (with moves only you have added at the end).
"use strict";

const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "study-guide.json");
const read = file => {
  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
    return { order: Array.isArray(d.order) ? d.order : [], done: Array.isArray(d.done) ? d.done : [] };
  } catch (e) {
    return null;
  }
};

const [baseFile, localFile] = process.argv.slice(2);
const local = localFile && read(localFile);
if (!local) { console.error("study-guide-merge: no local copy to merge."); process.exit(1); }
const base = (baseFile && read(baseFile)) || { order: [], done: [] };
const pulled = read(FILE) || { order: [], done: [] };

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const appendMissing = (list, extra) => list.concat(extra.filter(id => !list.includes(id)));

// ticks: three-way, so a tick or untick on either side is kept
const added = local.done.filter(id => !base.done.includes(id));
const removed = base.done.filter(id => !local.done.includes(id));
const done = appendMissing(pulled.done.filter(id => !removed.includes(id)), added);

// order: keep whichever side re-ordered (yours wins if both did)
const order = same(local.order, base.order)
  ? appendMissing(pulled.order, local.order)
  : appendMissing(local.order, pulled.order);

fs.writeFileSync(FILE, JSON.stringify({ order, done }, null, 2) + "\n", "utf8");
console.log(`Study guide: kept your changes on this computer (${added.length} ticked, ${removed.length} unticked${same(local.order, base.order) ? "" : ", re-ordered"}).`);
