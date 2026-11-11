# Visual-check tools

Node scripts that drive headless Edge to screenshot the site and check its layout. Node standard library only. Run them from `site/`.

## Setup

- Edge: set `EDGE` to its path if it is not `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`. Its profile goes under the OS temp folder and is removed afterwards.
- Site: `npm run build`, then `npx vite preview --port 4180`. `PORT` is the site's port (default 4180). Use `npm run dev` instead to check the style page; it serves on Vite's port (5173), so set `PORT=5173`.
- `DBG` is Edge's debugging port (default 9370); change it to run two tools at once.
- Puzzle arguments are full puzzle IDs (`a,b,c`), a positive count `N` for the first N entries of the running site's `/puzzles/index.json`, or `all`; anything else is an error. `stability.mjs` and `reveal.mjs` default to all puzzles, `baseline.mjs` to 4.
- `stability.mjs`, `reveal.mjs` and `baseline.mjs` set a non-zero exit code on failures or errors.

## Tools

| Tool | What it does | Usage |
| --- | --- | --- |
| `baseline.mjs` | Screenshots fixed states (list, play, hover, focus, Reveal joined and split; for the first puzzle also combat with an attacker and the end step) at every check size. | `node scripts/visual/baseline.mjs <out dir> [puzzles, default 4]` |
| `compare.mjs` | Pixel diff of two baseline folders: count and bounding box per differing image. | `node scripts/visual/compare.mjs <dir A> <dir B> [tolerance, default 8]` |
| `crop.mjs` | Stacks the same box from several PNGs, magnified, into one PNG. | `node scripts/visual/crop.mjs <out.png> <x0> <y0> <x1> <y1> <scale> <png>...` |
| `pixels.mjs` | Lists the pixels that differ inside a box, with both colours. | `node scripts/visual/pixels.mjs <a.png> <b.png> <x0> <y0> <x1> <y1> [tol]` |
| `shot.mjs` | One full-page screenshot of a URL (default size 1600×1000). | `node scripts/visual/shot.mjs <url> <out.png> [width] [height]` |
| `stability.mjs` | Hovers and drags every card; fails if any other card or life emblem moves, the preview covers the board, or the centre strip shifts. | `node scripts/visual/stability.mjs [scale] [width] [height] [puzzles, default all]` |
| `fit.mjs` | Per puzzle: card widths (battlefield, hand; layout widths, so a tapped card isn't measured by its height), top bar height, table extent, whether your hand's visible row ends below the window (`clipped`: your hand's row is pinned to the table's bottom, so this means the table runs off the window, not that cards are cut inside it) or the page scrolls sideways. Writes JSON; fails if any puzzle is clipped or overflows. | `node scripts/visual/fit.mjs <out.json> <w> <h> [scale] [puzzles, default all]` |
| `reveal.mjs` | Steps the Reveal through its beats; fails if boards, captions, the side column, the table height or card sizes change between stops. Writes `result-<label>.json` (and `shots/` with shots=1). | `node scripts/visual/reveal.mjs <out dir> <label> <w> <h> <dsf> <puzzles> <shots 0\|1>` |

`cdp.mjs` (launch Edge, DevTools protocol, puzzle list) and `png.mjs` (PNG decode/encode, pixel diff) are shared by the tools.

## Check sizes

2000×1064, 1600×1000, 1280×720, 1000×900 (what `baseline.mjs` captures).

## Telling noise from a regression

Capture the old code at least twice. A difference counts as noise only if it also appears between two runs of the same code (same box, similar pixel count). Anything else is a real change.

Known noise: the opponent's card-back fan strip, the playable glow's edge, the pulsing Lock in, and Edge's tiled frame right after a resize (hence the 1.5 s wait after each resize).

## Output

Screenshots are large (about 100 MB per set). The tools write only where you point them; keep the output outside the repo, in the plan's ledger, never in git.
