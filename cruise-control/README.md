# Cruise Control 2.0.0
- `extension/`: load unpacked in Brave/Chrome (chrome://extensions → Developer mode → Load unpacked). `cruise-control-2.0.0.zip` is the same folder zipped.
- `extension/CHANGES.md`: what changed (2.0.0 rename and branding, 1.7.0 backlog tickets, 1.6.0 privacy fixes). QA: `QA-RESULTS.md`.
- `brand/`: preview sheet and SVG sources for the icon set. `scripts/brand.py` regenerates the SVGs; `scripts/render.cjs` renders PNGs; `scripts/embed_favorites.py <extension> <brand/svg>` embeds icons into filter.js.
- `assets/favorite-inactive-master.png`: the supplied hollow star as recovered from the backlog PDF.
- Tests: `tests/run.cjs` (Playwright, real unpacked extension, synthetic page), `tests/core` (core logic).

Note: this folder was edited directly on the built `filter.js` (from the 1.6.0 privacy-fixed copy), not on `work/src`, so `work/build.py` and the Safari userscript don't include it yet.
