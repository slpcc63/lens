# Cruise Control 2.3.0: checked against "Cruise Control – Drawer Design Handoff" (Dec 11)

**Fixed** means it was wrong or missing in 2.2 and is fixed now. **Pass** means it was already right. **Open** means it isn't done yet, with the reason. All of this was checked on a practice page that imitates the Sniffies map, not on sniffies.com.

## 01 Header and status
- Fixed: "Cruise Control" title with four compact actions (Pause, Settings, Help, Close). Settings now uses a sliders icon.
- Fixed: "PRIVATE MAP FILTERS" plus a quiet count line, "30 profiles shown · 10 filtered".
- Fixed: Favorites starts collapsed and shows its count. "Filters active" (or "Paused") is on the same line.
- Pass: the tabs are Filters, Top Match and Bottom Match.

## 02 Status & account
- Fixed: five starter fields that are present but unset on first open, and unset values don't filter.
- Fixed: Row 1 has the Online status and Chat history dropdowns. Online status offers Online, 10 min, 30 min and 1 hr. Chat history offers With history and Without history.
- Fixed: Row 2 has the Require photos switch (off means no constraint) and the Host / travel chips. Host and Travel are independent, and choosing both matches either one (OR).
- Fixed: Row 3 is Profile type, with Verified, Anonymous and Registered. It's multi-select (OR), because each profile has only one type.
- Fixed: no "Any" options anywhere. Picking a dropdown's placeholder or tapping a chosen chip again clears it.

## 03 Form builder
- Fixed: no accordions.
- Fixed: a "Profile & preferences" card holds one full-width "Add a filter…" picker with no label above it, followed by "A few fields are shown by default. Add or remove filters anytime."
- Fixed: Position and Age are the only profile starters.
- Fixed: quiet "Who they are" and "What they want" subheads, and an empty group is left out.

## 04 Full form
- Fixed: no picker and no × buttons.
- Fixed: Status & account stays open. "Who they are" and "What they want" are collapsed by default, each with a short subtitle and an "N active" count.
- Fixed: same order and controls as the builder.

## 05 Fit the map
- Fixed: light surface, slim cool blue-gray edge, modest shadow, quiet monochrome controls and one blue accent. Controls have no boxed borders.
- Fixed: the floating button no longer has a square backplate behind the rounded dial.
- Open: the blue accent still needs tuning against the real Sniffies pin blue. I can't load sniffies.com from here.

## 06 Sticky footer
- Fixed: edits apply live and there's no Apply button.
- Fixed: Reset is on the left and Done on the right. Done only closes the drawer.
- Fixed: Reset now clears the current tab only and keeps the list of fields. On Filters, it keeps the default "Doesn't have · No PNP" rule so that no hard filter gets loosened.

## Field catalog and rules
- Fixed: "Who they are" always comes before "What they want", whatever order fields are added in. A late-added "Who they are" field goes above the first "What they want" field.
- Fixed: Position is a searchable multi-select with removable pills, in Sniffies' order and wording (Dom Top … Side).
- Pass: Age, Weight and Endowment have paired number boxes, and Height has paired selects.
- Changed: Expression moved to "Who they are".
- Pass: Looking for and Into are searchable multi-selects. Comfort levels, Fetishes, Kinks and Interaction use Has / Doesn't have with a tag picker.
- Pass: each pill states its operator and tag. Choosing the opposite operator replaces the pill, so a field can never hold a contradictory pair.
- Fixed: pills show below each picker, there's no empty pill area, and after two rows the rest collapse into "+N more".
- Pass: aliases are normalized (Body-Armpits = Armpits).
- Body type: kept as a searchable multi-select instead of a plain select. A single select would have changed what existing filters mean.
- Open: Gender and Sexuality aren't added. The handoff says to use verified profile data, and I haven't seen those fields in Sniffies' data yet.
- Fixed: only Filters has the picker. Removing a field clears its values, and re-adding it starts blank. Removed starter fields stay available in the picker.
- Pass: ranges apply after a short pause or on Enter or blur. An incomplete or invalid entry keeps the last valid range.

## Match behavior
- Pass: Top Match and Bottom Match only add rings and never hide or bring back a profile. All three tabs share the Filters field list, and each tab keeps its own values.
- Fixed: each Match tab shows a ring-colored helper line ("Adds a cyan ring. Does not hide profiles."), then "Highlight above", the slider and 75% shown once.
- Verified in code: the comparator is "above". A profile qualifies when its match percentage is greater than the setting (75% does not qualify at 75). The slider runs from 50 to 95 in steps of 5.
- Fixed: cross-tab guardrail. Removing a shared field that has rules on a Match tab says which tabs were cleared and offers Undo.
- Pass: switching layouts changes nothing about who is shown or highlighted.
- Pass: the form builder toggle is in Settings and is marked as a trial.

## From the earlier notes (still apply)
- Visiting is available in the picker and in the full form's Status & account. It isn't a starter, because the handoff lists only five starters.
- The badge on the floating button counts the profiles still showing.
