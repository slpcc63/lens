# Cruise Control 2.0.0
Run `python3 build.py`, then use:
- **Brave / Chrome:** `dist/chrome` (chrome://extensions → Developer mode → Load unpacked) or the chrome zip.
- **Firefox 128+:** `dist/firefox` (about:debugging → This Firefox → Load Temporary Add-on → pick its manifest.json). A permanent install needs Mozilla signing (unlisted is fine).
- **Safari / iPhone:** `dist/cruise-control.user.js` in the Userscripts app. Settings there use page storage (see `src/CHANGES.md`).

Source is `src/` only. `brand/` holds the icon art and previews, `scripts/` the icon tools, `tests/` the browser and core suites, and `QA-RESULTS.md` the latest results.

Note: the older `work/` pipeline and root `sniffies-comfort-filter.user.js` (Lens 1.5.0) are left untouched for the Codex branches; this folder supersedes them for the extension.
