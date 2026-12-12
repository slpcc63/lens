# Cruise Control 2.3.0: drawer rebuilt from the Dec 11 design handoff

See docs/drawer-handoff-checklist.md for each handoff item marked pass, fixed or open. In short:
- **Light drawer.** A light surface with one blue accent, slim edge and modest shadow. The floating dial has no square backplate.
- **Header:** Cruise Control, then PRIVATE MAP FILTERS and "N profiles shown · N filtered". The Favorites row shows its count and "Filters active". The Settings icon is now sliders.
- **Status & account:** Online status and Chat history dropdowns on one row; Require photos switch and Host / Travel chips; Profile type (Verified / Anonymous / Registered); Visiting (Visiting / Not visiting). Everything starts unset, with no "Any" options.
- **Form builder (trial):** a "Profile & preferences" card holds the "Add a filter…" picker (Filters tab only) and a hint line. Position and Age are the starters. Quiet "Who they are" and "What they want" subheads appear, in fixed order.
- **Full form:** Status & account stays open. "Who they are" and "What they want" are accordions, collapsed by default, each with "N active".
- **Match tabs:** a ring-colored helper line, then "Highlight above", the slider and the percentage shown once.
- **Pills:** two rows, then "+N more". Removing a field that a Match tab uses says so and offers Undo.
- **Reset** clears the current tab only. Done closes the drawer.
- Positions now use Sniffies' order and wording. Expression moved to "Who they are". Require photos replaces "Has photo yes/no", and any saved "No photo" rule is dropped.

---

# Cruise Control 2.2.0: layout round 3 (Dec 11 feedback, second set)

- **One combo box per field.** Every option field is a single box: type to narrow the list, or tap to see it all. Long lists stay grouped by Sniffies' sections (Body, Clothing...). Picking applies at once (no + button). Body type, Role / position, Profile type, Host / travel, Looking for and Into toggle values on and off. Comfort levels, Expression, Fetishes, Kinks and Interaction add Has / Doesn't have. When a field isn't being used, it shows only what's chosen.
- **Typing in the panel** no longer reaches Sniffies' own keyboard shortcuts.
- **Sections:** Activity (Online, Chat History, Visiting), **Who they are** (Profile type, Has photo, Age, Height, Weight, Endowment, Body type, Role / position) and **What they want** (Host / travel, Looking for, Into, Expression, Comfort levels, Fetishes, Kinks, Interaction). Sections fold; fields don't. Section headings sit furthest left and field labels one step in. Section names are set in one place (SECTION_TITLES).
- **Segmented controls** for Online (Any, On, 10m, 30m, 1h), Chat History, Visiting and Has photo (Any, Yes, No). Tapping the chosen value again clears it.
- **Everything applies automatically.** Typed ranges apply 0.7 s after typing stops, or at once on Enter or when you leave the box. Apply is now **Done**, which just closes the panel. Reset now also clears typed ranges. Before, those were cleared only after pressing Apply.
- **Badge = profiles still showing** (99+ cap). The panel says "24 shown · 9 filtered", with "Filtered: 6 didn't match · 3 missing details" under it.
- **New fields** (unverified on live Sniffies): Profile type (Verified / Registered / Anonymous), Visiting and Has photo. They come from the map pin: a globe means visiting, a mask means anonymous, a check means verified, an orange host icon means hosting, and a pin with no picture means no photo. They also come from the profile data where the field names match a guess. "No" (and Registered) is only inferred once the matching icon has been seen on some pin this session. Technical status now lists "Map pin icons seen" and how many pins had each detail.
- **Form Builder** (Settings, for user testing): Yes shows only the fields you add from an "Add a filter…" combo box at the top. It starts with Online, Host / travel, Has photo, Profile type, Chat History, Role / position and Age, plus any field that already holds a value. Each field has ×, which clears its value in every tab. Fields have no "Any" option there. One hint line. The field list is shared by Filters, Top Match and Bottom Match. No goes back to the full grouped form.
- Helper text moved: the Favorites note is now hover text and part of Help, and "Hides profiles that don't match" is the Filters tab's hover text. The chat-history "?" is now a bordered "Info" button.
- Top/Bottom scoring: a multi-choice group (for example, two body types) now counts as one point, like Looking for already did, so choosing more options no longer lowers the score. "Doesn't have" picks count one point each.

---

# Cruise Control 2.1.0: fixes and panel redesign (Dec 11 feedback)

- **Drag fixed.** The floating button moves again. In 2.0 the larger dial picture inside it was being dragged as an image, which cancelled the move. It also stays put after a reload.
- **Match threshold.** Top Match and Bottom Match now say "Highlights profiles matching more than 75% of these with a cyan (violet) ring", with a "Match above" slider (50–95%, steps of 5) saved separately for each tab. The scoring is unchanged; only the cut-off is now yours.
- **Categories and duplicate tags.** In long lists such as Fetishes, Body, Clothing and Underwear are now sections of the option list (grouped in the dropdown), not part of the option name. "Body-Armpits" and "Armpits" are one option and match either spelling; so are "Age-Play" and "Age Play", and "Mutual" and "Mutual Play". Saved rules and seen options are converted automatically.
- **Panel layout**, top to bottom: header (PRIVATE MAP FILTERS, Cruise Control, plain grey Pause, Settings, Help and Close icons); a one-line status with a small detail line; Favorites; tabs (one line, equal height) with a short description; Online status and Chat history dropdowns side by side; Ranges (folds); Body type and Role / position as compact tap chips; Profile details (Location, Looking for and Into chips, plus Expression); Comfort levels; Fetishes, Kinks and Interaction (each folds and shows a count); then Reset and Apply filters.
- **Expression, Comfort levels, Fetishes, Kinks, Interaction** all use the Comfort levels pattern: Has / Doesn't have, an option, and +. The long lists add a search box, and active rules show as removable pills under each one.
- **Look.** Flat dark surfaces (#0F111A base, #161926 cards, #1E2233 inputs) with borders only for focus. The blue-violet gradient is kept for Apply filters alone.
- Chat-history help moved behind a small "?" next to its label.
- Tabs renamed: Top Preferences → **Top Match**, Bottom Preferences → **Bottom Match** (Shannon's pick).
- Filtering and scoring rules, Reset and Apply are unchanged. Every Filters option is also in Top and Bottom Preferences.

---

# Cruise Control 2.0.0: new name and branding

- **Renamed** from Lens to Cruise Control everywhere: extension name, toolbar title, popup, panel, help, accessibility labels, diagnostics. "BRAND TBD" and every Doxle name are gone. The description says "Works with Sniffies. Not affiliated with Sniffies."
- **Internal names** changed too: the page-to-extension event is now `cc-bridge-v1`, and the code uses `CC_ICONS` and `data-cc-control`. Storage keys (`sniffies-comfort-filter.*`) are kept on purpose, so saved filters and favorites carry over.
- **New original artwork** (sources in `brand/svg`, generator `scripts/brand.py`):
  - App icon: a cruise dial (gradient gauge, white needle, amber hub) on a night-blue tile. A simpler, heavier version is used at 16 and 32 px.
  - All Doxle control icons (filter, settings, help, close, pause, play, add, remove, check, refresh) replaced with a matching line-icon set, embedded as SVG.
  - Saved-favorite star: a filled, faceted cyan-to-violet star with a bright center, drawn to pair with the supplied hollow star. It replaces the old Doxle star. If the original crystalline star turns up, drop it in as `icons/favorite/favorite-active.png` and re-run `scripts/embed_favorites.py`.
- **Colors:** Night #0B1023, Panel #1A2247, Cyan #22D3EE (Top), Blue #3B82F6, Violet #A855F7 (Bottom), Amber #FFB547 (counts, focus). Match rings and highlights use the same cyan and violet.
- Preview: `brand/cruise-control-brand-preview.png`. Other icon ideas (pin + star, radar, road, CC monogram, sliders): `brand/cruise-control-icon-options.png`.
- **One build for every browser:** `python3 build.py` makes `dist/chrome` (Brave/Chrome), `dist/firefox` (Firefox 128+, add-on ID {88243e08-6f4a-45e5-be14-da771cfb2703}, declares no data collection) and `dist/cruise-control.user.js` (Safari/iPhone through the Userscripts app), plus zips. It replaces the old Lens 1.5.0 userscript.
- **Safari userscript storage:** userscripts have no private extension storage, so in Safari, settings and favorites use the page's localStorage, the way Lens 1.5 did. That means Sniffies' own scripts could read them there. Brave, Chrome and Firefox keep them private.

---

# 1.7.0: Cruise Control backlog (CC-001 to CC-012)

Built on Lens 1.6.0 (the privacy-fixed copy in `lens-brave-fixed`, itself from 1.5.1). The 1.6.0 notes follow below. Not released, not published, not tested on the live site.

## Stage 1: favorites
- **CC-011 favorite icons.** The profile star is now a real toggle button (`aria-pressed`, accessible name, 42 px target) showing the supplied hollow cyan-to-purple star when not saved. Icons are bundled in `icons/favorite/` and embedded as local data URIs (no web requests). Both states render in the same 32 × 32 box. Map pins of saved friends show the saved-state icon.
  - **Gap:** the original *filled crystalline* star was not in the backlog export. Until it is supplied, the saved state uses the previous Lens star as a stand-in, and Technical status says "interim". To finish: save it as `icons/favorite/favorite-active.png` and run `python3 scripts/embed_favorites.py <extension folder>`.
  - The hollow star came from the PDF export (1254 px with alpha). Its master is kept as `favorite-inactive-master.png`; the shipped file is trimmed and resized to 96 px (10 KB).
- **CC-002 duplicate stars.** Cause found in the code: the profile selector `app-profile [id^="profile-"]` also matches inner elements such as `id="profile-photos"`, and on a `/profile/<id>` route each of them got its own Lens star. Lens now uses only the outermost profile element, keeps one star per profile id, removes any stray Lens star it doesn't own, and attaches listeners once per star. Sniffies' own favorite button is never touched. Technical status counts Lens favorite controls per open profile.

## Stage 2: online status
- **CC-001.** The picker now offers Any time / offline, 10 minutes, 30 minutes and 1 hour. The old picker had no "any" option, so a chosen window could not be removed. Any time / offline removes the online rule entirely; changes apply at once, are saved, and Reset restores Any time. A rule saved earlier as "Online now" still works and shows as "Online now (saved earlier)" until it is changed.

## Stage 3: profile detail filters
- **CC-003 to CC-009.** One reusable toggle-chip group (buttons with `aria-pressed`, keyboard and pointer, visible focus, a per-group Clear) renders Location, Looking for, Into, Expression, Fetishes, Kinks and Interaction.
  - Any selected value in a group matches (OR); every group with a selection must match (AND).
  - Location offers the approved Host and Travel; any value containing "host" or "travel" maps to them.
  - Other groups list only values Lens has actually seen. The list of seen labels (no profile ids) is kept in extension storage so the chips are there after a reload.
  - Values are normalized for case, spacing, apostrophes and camelCase/underscores, then deduplicated.
  - Sources: (1) profile rows whose title matches the attribute (with or without "My "), read the same way as the existing Comfort Levels row; (2) fields of the same name inside the profile data Sniffies already sends. **Both field names are unverified guesses** until checked on the live site; Technical status lists the row titles and stat ids it sees, to make that check quick.
  - Missing vs unknown vs empty: never seen → missing; seen but unreadable or `null` → unknown; an explicit empty list → empty. Missing and unknown follow the "When details are missing" setting. Empty is a confirmed mismatch.
  - Works in Filters (hides) and in Top/Bottom Preferences (one scoring point per group).

## Stage 4: chat history
- **CC-010.** A three-option control (Any / With history / Without history, a radio group with arrow keys). Status is `present`, `absent` or `unknown`.
  - Sources, semantic first: a boolean chat flag on the profile record (names such as `hasChat`, unverified), then a map-marker class that names chat state (such as `has-chat`, unverified). Colour is never used.
  - Unknown is never treated as "no history". It follows the missing-details setting. Message contents are not read; chat, message and conversation responses are still skipped by the bridge.
  - Native chat indicators are untouched. Technical status shows with / without / unknown counts and the marker class names seen.

## Stage 5: match rings
- **CC-012.** Map-pin Top/Bottom matches now use a separate ring layer instead of an outline on the photo: 4 px ring, static glow (`box-shadow`), concentric with the avatar, 2 px clear of it so Sniffies' own border (online or chat colour) stays visible, `pointer-events: none`, no animation, and repositioned only when the avatar's size changes. "Both" adds a second violet ring. Match scoring is unchanged. Photo cards and open profiles keep the existing outline. Whether rings belong outside the map is still an open question.

## Also fixed
- An existing bug (in 1.5.x and 1.6.0): re-applying `inert` to an already hidden pin fired a mutation that started a new scan every 70 ms for as long as any profile was hidden. Lens now makes no DOM changes while idle.
- Reset button contrast in light mode.

---

# Lens 1.6.0 (copy of 1.5.1; the original is unchanged)

## Privacy: settings and favorites out of the page
- Favorites, friend names, filter rules, preference ranges, settings, on/off state and the button position now live in `chrome.storage.local` (new `storage` permission). Sniffies' own scripts cannot read it.
- On first run, 1.5.1 data is moved from sniffies.com's localStorage into extension storage, then deleted from localStorage. Other localStorage keys are untouched.
- The panel and favorite stars now render in closed shadow roots, so page scripts can't read names off the panel either.
- `filter.js` (UI, filtering, storage) now runs in the extension's isolated world. Only the new `bridge.js` runs in the page's world. It holds no settings or names, and only passes response text one way, page to extension, through a `lens-bridge-v1` DOM event.

## Fewer page changes
- The `JSON.parse` override is gone. It was a fallback for Safari userscripts that start late, which an extension at document_start doesn't need, and the fetch/XHR/WebSocket readers already pick up the same map lists.
- `fetch`, `XMLHttpRequest.open` and `WebSocket` are still wrapped (read-only, Sniffies URLs only, chat/account/payment paths skipped, 4 MB cap). Which of the three actually carries map data on Sniffies needs a live check: the Technical status panel counts each.

## Branding
- Name: "Lens — Comfort Filter". "Sniffies" appears only as "Works with Sniffies" in the description.
- "DOXLE FAMILY" is replaced with the placeholder "BRAND TBD" in the popup and the panel.

## Not done here
- Firefox gecko ID and the `world: "MAIN"` check (fix 4 in the handoff).
- Live test on sniffies.com. Tested only in headless Chromium against a mock page.
- A page script could still dispatch fake `lens-bridge-v1` events to show fake profile data in the panel. It can't read anything back.
