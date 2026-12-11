# Cruise Control 2.2.0: QA results, December 11, 2026

2.2.0 run (layout round 3). The suite has 53 checks: the 2.1 checks, updated for combo boxes and segmented controls, plus the shown/filtered badge, tapping a segment again to clear it, ranges applying by themselves, the section layout and indent, the pin icons (visiting, profile type, photo) and Form Builder:
- `dist/chrome` as a real unpacked extension: **53 passed, 0 failed**.
- `dist/cruise-control.user.js` injected into the page the way Userscripts does: **53 passed, 0 failed** (in Chrome, not Safari).
- Core logic suite: **94 passed, 0 failed** (adds account fields, pin signals and one-point-per-group scoring).
- Firefox: not run (see 2.0.0 notes).
- The new pin-icon fields were tested against made-up icon names on the mock page only. Sniffies' real icon names are still unknown; Technical status lists them.

**Build:** `src/`, packaged by `build.py` into `dist/`. SHA-256 in `SHA256SUMS.txt`. Git: slpcc63/lens branch `claude/cruise-control-1.7.0`, folder `cruise-control/`.
**Browser:** Chrome for Testing 158, headless, real unpacked MV3 extension (`--load-extension`). Distribution method tested: unpacked only.
**Page:** a synthetic Sniffies-like page (`tests/fixture.html`) with made-up profile ids and data. No real profiles, messages or accounts were used. **Not tested on sniffies.com, in Brave, on Firefox, Safari or a phone.**
**Test build difference:** the only change is that the panel's shadow roots are opened so the test can click inside them.

## Results
- Browser integration: **40 passed, 0 failed** (`tests/run.cjs`, output in `tests/browser-results.txt`).
- Existing Lens core-logic suite from the repo (`work/tests/*.test.cjs`), run against the new core: **90 passed, 0 failed**.
- `node --check` passes on filter.js and bridge.js; manifest parses.

## By ticket
| Ticket | Status | Verified on the mock page |
|---|---|---|
| CC-001 Online status | Done | Four options; 10/60 min filter at once; Any removes the rule; saved across reload; Reset restores Any |
| CC-002 Duplicate stars | Done | 1 Lens star with nested and sibling `profile-*` elements on a `/profile/<id>` route; still 1 after repeated mutations; native star kept |
| CC-003 Location | Done, live check needed | Host / Travel chips; Host OR Travel; field names unverified |
| CC-004 to CC-009 | Done, live check needed | Chips built from seen values; deduplicated; OR within, AND between; explicit empty ≠ missing; Clear; keyboard; saved across reload; DOM rows feed values. Field and row names unverified |
| CC-010 Chat history | Done, live check needed | 3-state radio group with arrow keys; with/without/any; unknown follows missing-details; class-name detection; native indicator untouched. Real Sniffies signal not yet identified |
| CC-011 Favorite icons | Done (saved star is new art, not the lost original) | Toggle button, aria-pressed, accessible name, local asset, same 32 px box both states, switches on save. Saved-state star drawn for Cruise Control to pair with the supplied hollow star |
| CC-012 Match rings | Done | Ring present, concentric (±1 px), 4 px, static glow, no animation, pointer-events none, 2 px outside avatar so native border shows; removed when match ends; dual ring for both |
| Cross-cutting | See below | |

## Cross-cutting QA
- Functional and combinatorial: covered above.
- State and persistence: filters, chips, chat choice, online status and favorites survive a page reload. A full browser restart was not separately tested (chrome.storage.local persists by design).
- DOM lifecycle: no duplicate stars; rings cleaned up when matches end or Lens pauses.
- Performance: **0 DOM mutations by Lens in 1.5 s idle** with hidden pins (was a 70 ms rescan loop before; fixed).
- Map interaction: the ring does not intercept clicks on the avatar. Real panning and zooming were not tested (mock map has no MapLibre).
- Accessibility: chips are buttons with aria-pressed; chat control is a radio group; star is a labeled toggle; visible focus outlines.
- Responsive: panel fits a 375 × 667 viewport and scrolls; chips are 34 px tall.
- Regression: default No PNP rule, body-type filter, pause/resume, favorites.
- Browser compatibility: Chrome for Testing only.

## What a live check needs (before a release candidate)
1. Load `extension/` unpacked in Brave on the Mac and open Sniffies.
2. Open a few profiles, then open Cruise Control → Settings → Technical status. Send back only the lines "Profile rows seen", "Profile stat ids seen", "Map marker classes seen" and "Chat history on map". Those are field names and counts, no names or messages.
3. From those, confirm or correct the attribute row titles (CC-003 to CC-009) and the chat-history signal (CC-010), and check the ring and star placement on real pins and profiles.
4. Optional: if the original filled crystalline star turns up, swap it in (CC-011).

## Not covered by the backlog's prerequisites
- PROJECT-REPOSITORY-STANDARD.md, Compass metadata and issue reconciliation were not checked. The repo has 2 open issues (#1 Safari distribution, #2 iPhone settings sync); neither overlaps CC-001 to CC-012, so no ticket was duplicated.
- The repo's main branch is 1.5.0 built from `work/src` by `work/build.py` (also used for the Safari userscript). 1.6.0 and 1.7.0 were edited on the built `filter.js`, so they are not yet folded back into `work/src` or the userscript build.
