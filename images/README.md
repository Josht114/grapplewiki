# Your own photos

Put your own photos here (.jpg, .jpeg, .png, .gif, .webp or .avif) and add them to a page's `## Images` section, or the **Images** box in the page editor.

## Folders

Every wiki page has its own folder, named after the page, in three levels: `Top` / `Bottom` / `Standing` / `50-50` / `Concepts`, then the position, then the move.

| Page | Its folder |
| --- | --- |
| A top or bottom position, e.g. Bottom side control | `images/Bottom/Side control/` (named without "Top" or "Bottom") |
| A variation, e.g. Bottom half guard (deep half) | `images/Bottom/Half guard (deep half)/` (its own folder, next to `Half guard`) |
| A move, e.g. Side control escape (frame & shrimp) | `images/Bottom/Side control/Side control escape (frame & shrimp)/` (inside the position the move starts from) |
| A neutral position and its moves, e.g. Double leg | `images/Standing/Double leg/`, `images/50-50/50-50 entry/` |
| A concept, e.g. Frames | `images/Concepts/Frames/` |

Characters Windows doesn't allow in folder names become `-`, so *50/50* is `images/50-50/`. The `.gitkeep` file in each folder just keeps the empty folder in Git.

When a page is added, renamed, merged, moved to another position or deleted, run this to bring the folders in line (it moves the photos and fixes the links on the pages, and never deletes a photo):

```sh
node image-folders.js
```

## Adding a photo to a page

```markdown
![1. Frame one forearm on the neck, the other hand on the hip (own image)](images/Bottom/Side%20control/Side%20control%20escape%20%28frame%20%26%20shrimp%29/frame.png)
```

- In the link, write a space as `%20`, `&` as `%26`, `'` as `%27`, `(` as `%28`, `)` as `%29` and `,` as `%2C`. Other characters (except letters, digits, `-`, `_` and `.`) aren't allowed, so keep them out of file names.
- Move pages show a dashed **Photo needed** box for each key step without a photo, written as `![2. Trap their foot](needed)`. Hover over the box to see which folder its photo goes in. When you have the photo, save it there and replace `needed` with its path.
- The photos are committed and pushed with your pages when you run `finish.bat`. Large photos make the repository big, so shrink them to about 1200 px wide first.
