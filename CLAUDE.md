# GrappleWiki: notes for Claude

## Two home tables: keep them in sync

The home page has two tables, switched with the **Simplified / Full** toggle:

- `layout` in `wiki.json`: the **full** table (every position).
- `simpleLayout` in `wiki.json`: the **simplified** table (a hand-picked subset of positions).

**Every change must be applied to both tables.** Whenever you add, rename, merge, move, re-order or remove a position, update `layout` and `simpleLayout` together:

- Renamed or merged page id: replace the old id in both lists, and add an entry to `aliases`.
- Deleted position: remove it from both lists.
- New or moved position: put it in the full table; also put it in the simplified table if it is one of the simplified positions or replaces one. Ask the user if it isn't clear whether it belongs in the simplified table.
- Re-ordering or re-grouping (e.g. top/bottom pairs, standing/guard/legs/post guard groups): apply the same order and grouping in both tables wherever the position appears in both.
- Code changes to how the grid is drawn go in `gridTable()` in `app.js`, which builds both tables; never special-case only one of them.
- A third toggle, **Your game**, shows the simplified table cut down to the moves in the user's game (`gridTable(simpleLayout, …, only)`, using `coreGameIds()`), dropping positions with no picked moves. It needs no separate updating.

Techniques don't need double entry: both tables are built from the same `pages/techniques/*.md` files.

The **Flow chart** page (`#/flow`, `viewFlow()` in `app.js`) is drawn from `simpleLayout` plus the transitions between those positions, so it updates itself whenever the simplified table or a transition changes. Don't hard-code positions into it.

Both charts (Flow chart and the Core game chart) share one drawing engine in `app.js`: `layoutChart()` hands the positions and arrows to ELK (the Eclipse Layout Kernel, vendored as `vendor/elk.bundled.js`, elkjs 0.9.3, EPL-2.0 licence in `vendor/elk-LICENSE.md`), whose layered algorithm stacks positions from negative at the bottom to positive at the top (each category is an ELK partition, drawn as a band), orders them to keep crossings down, and routes the arrows at right angles between the boxes. The Flow chart passes `merge: true` so arrows into the same position share a trunk; the Core game chart doesn't, so each arrow can carry its transition's name. `flowNodes()` lists the simplified-table positions both charts start from. ELK is asynchronous, so `wireFlow()` and the Generate button fill the charts in after the page is drawn. Fix or improve chart drawing in `layoutChart()`, not in one chart only. ELK layout options for labels (`elk.edgeLabels.*`) only work on each label, not on the graph; and don't turn on `elk.layered.compaction.postCompaction`, it moves positions out of their category bands.

The **Game picker** page (`#/core-game`, named "Game picker" in the nav; called the Core game page in the code: `viewCoreGame()` / `coreGameChart()` in `app.js`) also lists the positions from `simpleLayout`: each has a Submissions cell and a Transitions cell holding any number of dropdowns (filled from that position's techniques), each with a × to remove it, plus an "+ Add" button (`coreCellHtml()`). The user's picks are saved in `core-game.json` (`{ picks: { positionId: { subs: [id, ...], transitions: [id, ...] } } }`; an empty list means the user cleared it, a missing list means a position with 1–2 options gets them all pre-picked). When a technique or position id is renamed, merged or deleted, update `core-game.json` too, or that pick silently drops out. The generated chart stays on the page until it's generated again: it's drawn from a copy of the picks taken when Generate was clicked (`chartPicks`, kept in the browser's localStorage), and when the dropdowns stop matching that copy the page shows an "Out of date" marker and a ⚠ on the Regenerate button.

The **Your game** page (`#/your-game`, `viewYourGame()` in `app.js`) is a read-only report of the same core game: stats, an at-a-glance table, a flowchart (`coreGameChart(picks, { report: true })`, drawn by `wireYourGameChart()`), gaps (dead ends, positions with no way out, positions not in the game), and every picked move with its summary and key steps, grouped by position. It reads the picks through `currentGamePicks()` (unsaved picks if there are any, otherwise the saved game), the same source as the home-table highlight, so it needs no separate updating.

The **Move list** page (`#/move-list`, `viewMoveList()` / `moveListText()` in `app.js`) is the same game as a plain list grouped by position, with a Copy list button that copies it as plain text. It also reads `currentGamePicks()`, so it needs no separate updating.

The **Study guide** page (`#/study-guide`, `viewStudyGuide()` / `wireStudyGuide()` in `app.js`) lists every move in the same game (`currentGamePicks()`, via `studyGuideMoves()`) as one numbered list in the format `Move (Starting position)`, which the user re-orders by dragging or with ↑ ↓ buttons, and ticks off with a checkbox when studied (shown struck through, with an "N of M done" count and a percentage-complete bar, `sgProgressHtml()`). Rows are colour-coded, with a legend: the hue is the starting position's home-table category (`positive` green = advantageous, `neutral` yellow, `negative` red = disadvantageous, via `sgCat()` from `placements`), submissions in a strong shade and transitions in a light one (`sgKind()`; `.sg-*` classes in `styles.css`). Each change saves straight away to `study-guide.json` (`{ order: [techniqueId, ...], done: [techniqueId, ...] }`, through `PUT /api/study-guide`). Moves new to the game go at the end; moves taken out of the game are hidden but keep their place and tick in the file. Never change `done`; only the user ticks moves off. Because the file changes whenever the user ticks a move, `setup.bat` sets local changes to it aside before `git pull`, then combines them with GitHub's copy using `study-guide-merge.js` (three-way: ticks and unticks from both sides are kept; whichever side re-ordered wins). When a technique id is renamed or merged, update `study-guide.json` too.

The **Quiz** page (`#/quiz`, `viewQuiz()` / `quizQuestions()` / `wireQuiz()` in `app.js`) asks multiple-choice questions about the submissions in the same game (`currentGamePicks()`), built from each submission's page: its position, its summary (with the move's name hidden), its first key step and the first sentence of its Defense. Wrong answers come from the other submissions in the game, so keeping those page sections filled in keeps the quiz working; it needs no separate updating.

The **To add** page (`#/to-add`, `viewToAdd()` / `wireToAdd()` in `app.js`) lists common BJJ moves that aren't in the wiki yet, grouped by starting position, each with a **To add** checkbox. The list and the ticks are in `move-ideas.json` (`{ toAdd: [id, ...], moves: [{ id, name, from, col, note }] }`; the page saves only `toAdd`, through `PUT /api/move-ideas`). A move drops off the page by itself once a technique page with the same name or id exists. When the user asks for the ticked moves to be added, make each a page to the standard below; leave the entry in the file. Never change `toAdd` yourself, and only add to `moves` moves not already in the wiki, with a `from` that is a real position id.

After any such change, check that every id in `layout` and `simpleLayout` has a file in `pages/positions/`, and run `node image-folders.js` so the photo folders follow the page names.

## Project conventions

- Every wiki page is a Markdown file: `pages/positions/`, `pages/techniques/`, `pages/concepts/`. The file name is the page id. The format is in `README.md` and `pagefile.js`.
- Run with `node server.js` (http://localhost:8417). The browser editor saves to the page files through the server.
- **Edits from the browser never silently undo changes made to a file since the browser loaded it** (e.g. photos you added while the user had the editor open). Each page carries a `version` (a hash of its file, `versionOf()` in `server.js`); saves send it as `baseVersion` and the server refuses with 409 and the file's current copy if it no longer matches. The editor then shows what changed on each side and lets the user combine both changes (when they touched different sections), save theirs anyway, or load the newer version (`showConflict()` in `wireEditor()`); the status buttons just apply the new status to the current copy. Keep sending `baseVersion` from any new code that saves a whole page.
- Position names follow `[Top|Bottom] [position] ([variation])`, and every top/bottom position names its `counterpart`.
- The grids have two columns: `col: sub` (submissions) and `col: transition` (moves you to another position; `to` must be set). There is **no defense column and no separate defense pages**.
- **Defenses live on the page of the move they stop**, in that technique's `## Defense` section (a paragraph, then numbered steps). When adding a defense, add it to the attacking technique's file; never create a standalone defense page. Every submission should have a Defense section.
- Position pages list "Attacks to defend here" automatically from the `counterpart` position's techniques.
- Every technique has `attire: gi | no-gi | both`: `gi` for moves that need the gi (collar, lapel, sleeve grips), `no-gi` for moves only legal or practical without it (e.g. heel hooks under IBJJF gi rules), `both` otherwise. Set it on every new technique.
- `status` colours the move on the home tables (`SHOW_STATUS_COLOURS` in `app.js` switches the colours off). The user can change it with the Draft / Needs work / Reviewed / Learnt buttons at the top of each technique page (`statusPickerHtml()` in `app.js`), which save the file straight away:
  - `learnt` (bright green, "Learnt"): the user has learnt the move. Only the user sets this; never change it.
  - `complete` (green, "Reviewed"): the user has reviewed the page and signed it off. Only the user sets this.
  - `review` (orange, "Needs work"): the page meets the standard below but the user hasn't reviewed it yet. Set this when you finish bringing a page up to standard.
  - `draft` (red, "Draft"): the page doesn't meet the standard yet.

## How to do a move page: the standard

`pages/techniques/paper-cutter-choke.md` is the model page. Bring every technique page up to it, in this order:

1. **Header:** all fields set, including `attire`, and `to` for transitions.
2. **Summary:** one sentence saying what the move is and where it's done from.
3. **`## Key steps`:** 3–6 short numbered steps in the order you do them, one action per step.
4. **`## Detailed breakdown`:** the longer how-to, right after Key steps. `### Start: <position>` with a few bullets on the starting position, then one `### N. <key step text>` heading per key step with 1–4 detail bullets, then `### Common mistakes` (bold label, colon, explanation). Optionally `### If it fails`. Bullets start with `- `; `**bold**` and `[[Page name]]` links work. `pages/techniques/darce-choke.md` is the model. When you reword a key step, update its heading here too.
5. **`## Defense`:** one sentence, then numbered steps.
6. **`## Images`:** one line per key step, in step order. **The user sources the photos themself; never add web images (article photos, YouTube frames).** For each key step without a photo of the user's, add a placeholder `![N. <key step text>](needed)`, which the page draws as a dashed "Photo needed" box (`imageList()` / `contentBlock()` in `app.js`; `server.js` accepts `needed`). When you reword or add a key step, update its placeholder too. When the user adds a photo to a page's folder, look at it, replace the matching step's placeholder with `![N. <key step text> (own image)](images/<folder>/<file>)`, caption it by the step it actually shows, and credit it in Notes. Never remove or replace the user's own photos. The user's own photos go in the project's `images/` folder, which has one folder per wiki page **named after the page's name**, in three levels: first `Top`, `Bottom`, the neutral positions (`Standing`, `50-50`) and `Concepts`; then each position, named without its "Top"/"Bottom" and with each variation in its own folder (`images/Bottom/Half guard/`, `images/Bottom/Half guard (deep half)/`); then a folder per move under the position in its `from`, e.g. `images/Bottom/Side control/Side control escape (frame & shrimp)/`. A neutral position's moves go straight under it (`images/Standing/Double leg/`) and a concept's folder is `images/Concepts/<Concept name>/`. Characters Windows doesn't allow, like `/`, become `-` (`images/50-50/`). Each folder has a `.gitkeep`. **After adding, renaming, merging, moving (changing `from`) or deleting a page, run `node image-folders.js`**: it creates missing folders, moves each page's linked photos into its folder, rewrites the links, and removes empty folders no page uses; it never deletes a photo (`--dry-run` previews it). Photos are written as `![N. Caption](images/Bottom/Mount/Mount%20escape/<file>.jpg)`, with spaces as `%20` and `&` `'` `(` `)` `,` as `%26` `%27` `%28` `%29` `%2C` (served by `serveImage()` in `server.js`; `LOCAL_IMAGE_RE` in `pagefile.js` and `app.js` decides which paths are allowed and must stay the same in both, and `folderName()` / `positionFolder()` in `image-folders.js` and `app.js` must too).
7. **`## Video`:** one YouTube tutorial URL (or more, one per line; each one is embedded). Check it's public and embeddable first; members-only videos don't play. The watch page's `"playabilityStatus":{"status":"OK"` and `"playableInEmbed":true` confirm both.
8. **`## Notes`:** credits: the video's title and channel, and which photos are the user's own (e.g. "Photos 1, 3: own images, saved in images/Bottom/Mount/Trap and roll (upa)/.").

When a page meets the standard, set `status: review`, never `complete`.

## How to do a position page: the standard

Position pages teach how to play the position, not just which moves start there (the move lists are drawn automatically). `pages/positions/bottom-side-control.md` is the model page. Every position page has, in this order:

1. **Header:** `name`, `side`, `counterpart`.
2. **Summary:** one or two sentences: what the position is and what you want from it.
3. **`## Key points`:** 3–5 short numbered points, the quick version.
4. **`## Principles`:** the general principles, as `### ` headings with `- ` bullets (and `1. ` numbered lines under Priorities). Same format as a move page's Detailed breakdown; `**bold**` and `[[Page name]]` links work. Headings, in this order:
   - `### Goal`: one or two bullets: what you're trying to do here (attack, pin, escape, recover guard).
   - `### Base and posture`: where your hips, head and weight go.
   - `### Hands and arms`: where your hands and elbows go and which grips to get. Note gi vs no-gi differences when the grips change ("Gi: ... No-gi: ...").
   - `### Frames`: bottom and defensive positions only: which frames to make and how they make space. Leave it out on top positions.
   - `### Priorities`: 3–4 numbered steps in the order you do them.
   - `### Common mistakes`: 3 bullets, `**Mistake:** what it costs you.`
5. Optional `## Images`, `## Video`, `## Notes`, as on move pages.

Top and bottom counterparts should complement each other: what the top player wants (Priorities), the bottom page's Frames and Priorities stop, and each side's Common mistakes are usually what the other side exploits. Keep the Principles consistent with the page's Key points. Leg-entanglement positions are named from the attacker's side: `bottom-saddle` holds the saddle and `top-saddle` is the defender. Write for the defender on those pages, and note that IBJJF gi rules ban heel hooks.

The section is stored in the page's `principles` field (`pagefile.js`), cleaned in `server.js` (positions only), rendered by `contentBlock()` in `app.js` with the same `breakdownHtml()` as Detailed breakdown, and edited in the position editor's Principles box.
