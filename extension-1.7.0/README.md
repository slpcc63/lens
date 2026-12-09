# Lens 1.7.0: Cruise Control backlog (CC-001 to CC-012)

Unreleased work branch. `extension/` is a complete unpacked MV3 extension built on Lens 1.6.0 (the privacy fixes: chrome.storage, isolated-world filter.js plus page-world bridge.js, no JSON.parse hook, "BRAND TBD" placeholder), which started from 1.5.1.

It was edited directly on the built `filter.js`, not on `work/src`, so `work/build.py` does not produce it and the Safari userscript is unchanged. Folding it back into `work/src` is still to do.

- Changes: `extension/CHANGES.md`
- QA: `QA-RESULTS.md`
- Tests: `tests/run.cjs` (Playwright, real unpacked extension, synthetic page), `tests/core` (the repo's core suite run against the new core)
