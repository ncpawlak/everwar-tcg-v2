# Changelog

## Versioning Scheme

**Format:** `MAJOR.MINOR.PATCH` (e.g., `1.2.3`)

| Position | When to increment | Example |
|----------|-------------------|---------|
| **PATCH** (0.0.X) | Minor revision, bug fix, hot-patch, small change | `0.0.1` → `0.0.2` |
| **MINOR** (0.X.0) | Major feature addition, significant new functionality | `0.1.0` → `0.2.0` |
| **MAJOR** (X.0.0) | Full version release — a component of all accumulated changes, milestone delivery | `0.2.3` → `1.0.0` |

## Ownership

- The **Learner** updates this file after every cycle (Gate 3)
- The **Orchestrator** approves version number increments
- Version bumps are committed alongside learnings and docs

---

## [Unreleased]

#### Added
- **Start menu**: the game now opens on a Start menu with **Play** and **Configure**. Play leads into the existing deck → difficulty selection and then the match (with a Back button on deck selection); Configure opens the Configure screen with Back to the menu. Pre-game screen routing lives in a small `useScreenStore` (`src/app/screenStore.ts`).
- **Configure screen — card catalog & card builder** (`src/ui/ConfigureScreen.tsx`, `src/catalog/`): a spreadsheet of all 99 cards laid out like the “full Set Table v3” sheet (Name, Type, SubType/Timing, Allegiance/Class, Species, Level, HP, DMG, ACC, Armor Bars, Armor, Unique, Commander, Ability 1–3) plus code-only fields (equip restriction, Equipment extras). Columns sort, rows filter by type/allegiance/status and search name/type/ability text, and clicking a row opens a card preview.
  - **+ New Card** opens a card builder pop-up (Hero / Equipment / Ability) with a live preview, validation (unique names, Level 1–4, Commanders are Level 4, weapon class only on Weapons, …) and auto-fill combo fields for SubType, Allegiance, Species, Weapon class, Timing and equip restriction — a dropdown of existing values plus type-ahead completions, with new values allowed.
  - Every row has **Edit** (same builder, prefilled), **Delete** (inline confirm), and **Revert/Restore** for pending built-in changes.
  - **Nothing authored here affects games.** New cards are badged “Custom · not playable” and edits/removals of built-in cards are stored separately as “Edited · pending” / “Removal pending”; matches still use `src/state/cardData.ts` until the engine and AI are taught the new cards.
  - Saved to `data/custom-cards.json` in the repo through a dev/preview-server endpoint (`/__card-store`), so changes survive restarts and can be committed; falls back to browser localStorage when that endpoint isn't available.
- **CPU speed-up** button: a ▶▶ **CPU 1×/2×/3×** pill (top-left, next to Graphics/Motion, saved locally) makes the opponent's whole turn — phase steps, card reveals, dice, End dwell and its phase banners — run 2× or 3× faster. Your own turn's pacing is unchanged.
- Animation polish (`src/fx/`): optional HDR bloom post-processing, ACES tone mapping, CSS vignette, trauma-based camera shake, GPU particle bursts, and a shared UI flash clock.
  - Performance: a **Graphics: Standard/High** toggle (top-left, saved locally). Standard (default) renders directly for full frame rate; High adds half-resolution bloom with light MSAA (`?nofx` forces it off). Particle pools skip GPU uploads while empty and no longer allocate per particle each frame; canvas DPR is capped at 1.5.
  - UI rule: **flashing = the player can act here**, **solid = a state is on**. Drag/summon target slots, attack-ready Heroes and the amber pile flash in sync; turn frame, declared attacks and Armor glow are solid.
  - Summon reveal: the flat gold ripple is replaced by turning god-rays, a backlight glow and rising motes (crimson for opponent reveals).
  - Landing: a summoned card hits its slot with dust, sparks, a mat shockwave and a camera jolt scaled by Hero level.
  - Combat: attackers wind up and lunge at their target; on the strike the target recoils with a hit flash, impact sparks and a ring burst, and the camera jolts by damage (crits hit harder and show a gold "CRITICAL" number). Damage numbers punch in oversized and drift up.
  - Destruction: the X-slash now glows and is followed by embers, smoke and a heavy crimson shockwave.
  - Battle UX: while aiming, legal enemy Heroes show flashing gold reticles (solid when hovered) and illegal ones dim with a reason ("CAN'T TARGET", "MUST HIT OTHER", "NEEDS WEAPON"). Attack lines are glowing arcs that draw in, snap to the hovered target (red over illegal ones) and show "×N" when attacks stack. Opponent attacks draw in crimson one by one. Your Heroes show READY / AIMING / LOCKED or why they can't attack, and the HUD counts "ATTACKS SET" with an "End Battle" button that flashes once every able Hero has declared.
  - Hand: during your Main/Battle phase, cards you can play right now get a flashing gold rim and the rest dim. The hovered card tilts toward the cursor with a moving glare.
  - Turn change: a full-width "YOUR TURN" (gold) / "ENEMY TURN" (crimson) sweep with a light streak replaces the plain Draw-phase banner.
  - **Motion: Full/Reduced** toggle (next to Graphics, saved locally; defaults to the OS reduced-motion setting). Reduced turns off camera shake, shockwaves, hand tilt and banner slides (banners fade instead).
- Abilities for catalog cards outside the two decklists now work for player and CPU:
  - Battle Ability Cards: 10x Scope, Wind Adjustments, Armor Piercing Rounds (ignores Armor Bars/Value).
  - Equipment: Thermal Recon Drone (+10 ACC per enemy Hero), High-Ground Deployment (Recon-only; unarmed attackers can't target), Deployable Cover (auto −40 incoming), Mobile Ammo Carrier (auto extra attack after a damaging hit).
  - Continuous cards: Target Designation, Reinforcement Chopper (auto-resolve at End), Battlefield Scavenge (player taps ACTIVATE on the card once per turn — it flashes when usable; the CPU uses it at End); "Only 1" limit enforced.
  - Hero abilities: Holo-Target (turn-long ACC mark), Unconfirmed Kill (auto re-Set on first discard), Forward Intel (sequential deck-top reorder modal).
- Parse-coverage ratchet lowered to 20 unimplemented lines.
- **Dice tray** (`src/render/DiceTray.tsx`, `src/board/diceTray.ts`): a wooden, felt-floored tray now sits between the two fields.
  - Attack d20s are real numbered 3D dice rolled with rigid-body physics (Rapier, @dimforge/rapier3d-compat, loaded lazily in its own chunk; src/board/physicsDice.ts, src/render/d20Mesh.ts). They are thrown in from the attacker's side (your crimson dice from the right, the CPU's navy dice from the left), and tumble to a stop in the attacker's column, and the face that lands on top shows the rolled value. They cast shadows, plus a contact shadow on Performance graphics.
  - The first attack waits until every die has settled (the volley's simulated settle time, about 1–1.4 s), and once a die lands its rolled number pops up as large text above it (the top face's number also glows gold).
  - The opening coin flip happens in the tray: the coin rests, tosses up through several flips and lands gold (you) or red (CPU) side up, then disappears.
  - CPU dice throws follow the CPU 1×/2×/3× speed. Reduced Motion skips the throw and toss and shows only the landed die or coin.

#### Changed
- The board's two fields are spaced further apart to make room for the dice tray, and the camera is reframed to fit.
- The d20 that floated above an attacking card is removed; dice now roll only in the tray. HIT/MISS outcome popups stay on the card.
- The coin flip no longer covers the board with a full-screen overlay; only a "Coin flip — who goes first?" / "You go first!" banner remains.
- The coin flip is faster: COIN_FLIP_SPIN_MS 1800 → 1000 ms and COIN_FLIP_RESULT_MS 1300 → 900 ms.
- In Resolution, all attackers' dice are now rolled together into the tray, for you and the CPU. Attacks still strike one at a time using those rolls, with the striking attacker's die glowing gold. The dice stay in the tray until Resolution ends, and there is no separate roll between attacks.
- Dice in the tray are larger (radius 0.23 → 0.3) so their numbers read from the default camera.
- Reduced dice swing: a miss (roll above the ACC threshold) now deals **half damage** instead of 0, so attacks almost always chip in. Flat Armor still subtracts from miss damage.
  - An Armor Bar absorbs a miss completely and is **not** broken by it.
  - A natural 1 is now a **FUMBLE** (0 damage), replacing the old glancing half-damage roll. Crits and normal hits are unchanged.
  - A miss is not a Hit: on-hit riders, finishers, Bunker Busting, Disruptive Precision weapon strikes, and bar-ignoring abilities (e.g. Anvil) only trigger on normal hits and crits.
- Card text aligned with the Set 1 sheet: Target Designation reads "destroy or eliminate" (matching its rule), Subzero Marksman's ability renamed "Echo Target Acquired", Shadow Hack now reads "Disturb 1 card from your opponent's Deck" (same effect).

#### Fixed
- Replen/Commit Set accepts materials whose levels add up to **more** than the Hero's level, as long as every material is needed (e.g. two Level 2 Heroes for a Level 3). Before, the levels had to add up to exactly the Hero's level. Adding a spare material (2+2+2, or 3+1, for a Level 3) is still refused.
- Tray dice now come to rest by their attacker's column (within about 0.25) instead of bunching in a corner. Dice no longer knock into each other, start clear of the side glass, and don't slow down in flight. The felt soaks up their speed on landing, and longer throws lob higher. A die could also escape through the glass and fall out of the world; the glass is now taller and thicker and dice use continuous collision detection. Each die's aim is searched on its own (step, then bisect) until it rests on its column.

## [0.10.3] — Side-agnostic combat hooks

#### Added
- `src/cards/combatHooks.ts`: one set of combat / passive rules for both sides.
- The CPU now uses Pink Mist, Whiteout, Disruptive Precision (strikes a Weapon when its hit can't eliminate; Normal/Hard), Scavenge The Dead and Wingman.
- The player now gets Moonrise Ambush (the pinned bonus attack must go at Daybreak's target), Make An Example, Overpower, and Unnerving Survival (yes/no prompt).

#### Changed
- Both attack paths share the same on-hit riders (Whisper, Whiteout, Pink Mist, Make An Example, Anvil).
- `oppPinnedTargets` renamed to `pinnedTargets` (either side).
## [0.10.2] — Shared activation engine

#### Added
- `src/cards/activationEngine.ts`: one set of activated-ability rules (usable / cost options / targets / apply) for both sides.
- `src/cards/activationAI.ts`: the CPU now plans and uses every activated ability its Heroes have, with difficulty-scaled heuristics (Easy never activates).
- Newly parsed abilities: Sunrise Ambush, By Any Means, Continuation, Dictate Call-In.
- Multi-card cost picks ("send up to N") in the ability modal.

#### Changed
- Player activations, the inspection panel and card glow read from the shared engine; the old zone-based helpers were removed.
- Declining the Dictate Call-In pick sends all revealed cards to Replen.

## [0.10.1] — Shared On-Set engine

#### Added
- **Shared On-Set engine** (`src/cards/onSetEngine.ts`). "When this Hero is Set" and "used as material" abilities resolve through one code path for the player and the CPU.
- The CPU now gets Extra Baggage (draw on Replen Set) and Stay Armed (equip a Weapon from the Deck, then Disturb).
- The player now gets Shadow Hack: when a Jackal Infiltrator is used as material to Replen Set a "Jackal" Hero, you are offered to send it to the GY and mill the CPU's top card to its Replen.
- Tests: CPU-side engine tests (`onSetEngine.test.ts`) and a player Shadow Hack store test.

#### Fixed
- The CPU's Domination destroyed every non-Special Hero regardless of material count; it now uses the same victim rule as the player's.

#### Changed
- `PendingSummon` carries `materialIds` so material triggers know which Heroes were tributed.
- Removed `onSetNeedsChoice` / `onSetChoiceOptions` from `src/abilities/onSet.ts` (superseded by the engine).

## [0.10.0] — Shared card library: one spell engine for both sides

#### Added
- **Shared spell engine** (`src/cards/spellEngine.ts`). Every parsed B-card spell resolves through the same code for the player and the CPU, so a card behaves the same whichever side owns it. Side-agnostic state access lives in `src/cards/sideView.ts`; the CPU's picks and its "is this worth casting" check live in `src/cards/spellAI.ts`.
- **Newly parsed spells:**
  - Disarm
  - Unfortunate Standoff
  - Ruined Patrol
  - Team Contingency
  - Alliance of Zero

  The player can now cast all five; previously only the CPU had hand-coded versions. Alliance of Zero's recovery is optional (Decline).
- `playerGySentTurn`: the turn each card reached the player's GY, matching `oppGySentTurn`, for "sent to your GY last turn" checks.
- Tests:
  - player-side spell tests for the five spells above
  - a check that every library card parses, except an explicit list of unimplemented ones

#### Changed
- Removed the CPU's per-card spell handlers (`oppSpellFx` and its named branches). `planOppSpell` now plays each engine step as one visible effect beat.
- `abilityCardUnusable` uses the engine's side-aware `spellUsable`.
- `SpellChoiceModal`:
  - The confirm button text comes from the spell step.
  - It can show enemy cards.
  - Optional steps get a Decline button.
- `resolveSpellChoice` accepts `null` to decline an optional step.

## [0.9.2] — Battle-phase timing, Equipment placement, test cleanup

#### Added
- **Battle-phase Ability Cards.** B cards with Battle timing can now be played by the player during their own Battle phase (drag-drop, quick-set, drag highlight); Main-timed cards stay Main-only. Playing in the wrong window shows a notice. New `playWindow` / `playerCanPlayNow` / `wrongWindowNotice` (`cardRules.ts`); the CPU planner shares `playWindow`.

#### Changed
- **Equipment needs a linked Hero** unless the Equipment's ability text explicitly lets it be placed in an empty column (`equipStandsAlone`, `slotRules.ts`); placement helpers take an optional `standsAlone` flag.

#### Tests
- Removed two obsolete skipped B-card tests (old pre-v3 slugs; the behaviour is covered by the current Ability Card tests).
- Re-enabled the pile-ability suite (on-sent prompt, in-pile return) with injected ability text; no skipped tests remain.
- Added tests for play windows and stand-alone Equipment.

## [0.9.1] — Gameplay rules fixes

#### Fixed
- **Unusable Ability Cards can't be played.** A parsed spell that would do nothing (no unequipped matching Hero / no matching Deck card for Big Weapon Drop, unpayable Hand cost, failed "lost last turn" condition, nothing to draw / reveal / search) is now blocked for the player (drag-drop, quick-set, slot highlight; a notice explains why) and the CPU (every difficulty). New pure `spellUsable` (`spells.ts`) and `abilityCardUnusable` / `playerAbilityCardBlocked` (`cardRules.ts`).
- **Heroes Set this turn are no longer Replen / Commit Set materials**, for the player (affordability, highlight, material picker, confirm validation) and the CPU tribute planner. `boardMaterials` / `canAffordTribute` / `canDropCard` / `slotHighlightedForCard` take an optional `{ heroSetTurn, turn }`.

## [0.9.0] — Card graphics & format refresh

### Everwar — Military sci-fi visual pass ✅

> Presentation-only overhaul; no gameplay, state or input changes.

#### Changed
- **Card faces** are now a single painted canvas texture per card definition (cached) instead of ~15 text meshes: gunmetal chamfered frame with rarity trim, name banner with brass hex cost gem, emblem art window (NATO-style Hero unit symbols by role/allegiance, Ability timing icons, Equipment subtype icons, level chevrons, Commander hazard band, Unique tag, live Armor Bar cells), type line, rules box with ability titles, and footer stat badges (HP/DMG/ACC/ARM, Equipment `+N` bonuses, Ability timing plate). Fixes the overlapping footer stats.
- **Card backs**: shared painted navy hex-armor back with brass border and EVERWAR sigil (deck, opponent hand/deck). Face-down player deck now reads upright.
- **Board**: tactical hex playmat texture (faction-tinted halves, hazard centre line) and painted slot deployment pads (player teal / opponent red / gold highlight) replacing outlined planes + floating letters.
- **Lighting**: hemisphere fill, warm key and cool rim light.
- **Inspection panel** header shows the same painted card face.
- **Card-selection sub-menus** (Pile Search, Replen / Commit Set, ability cost / target, On-Set choice, spell cost / choice) share a new `src/ui/tacticalUi.tsx` kit: chamfered gunmetal panel with brass rim and hazard stripe, painted card-face tiles with brass selection ring and check badge, pulsing ring for activatable pile cards, header readouts, tactical buttons. Replen / Commit Set adds a segmented level gauge and thumbnail Equipment-keep chips; the picker detail strip shows a face thumbnail.
- Card palette expanded in `cardTheme.ts` (frame metals, brass, stat colors, allegiance colors); type accents retuned.

#### Added
- `src/cards/cardLayout.ts` (+ tests): pure face layout regions, stat badges, type line, rules blocks, word wrap/clamp, texture cache key.
- `src/cards/canvasKit.ts`, `cardFaceTexture.ts`, `cardBackTexture.ts`, `src/render/boardTextures.ts`, `SlotPad.tsx`. All fall back to plain materials when no 2D canvas exists (jsdom).

## [0.8.0] — 2026-08-23

### Everwar — Phase 7: Two-Sided Turn, Bidirectional Combat & Opponent AI ✅

> Phase 7 promotes the opponent from a passive mirrored board into a real second player: it draws, summons A/B/C cards, and attacks on its own auto-run turn, driven by a simple heuristic AI through the same phase machine and pure rules modules the player uses. Stack unchanged: TypeScript · React + Vite · Three.js / React Three Fiber v8 + drei · Zustand · @react-spring/three · Vitest.

#### Added

- **Opponent as a full player** — the opponent gets its own real state slice: `opponentDeck`, `opponentHand`, `opponentReplen`, `opponentGraveyard`, and a full A/B/C board (`opponentBoard` O1–O4, `opponentBBoard` OB1–OB4, `opponentCBoard` OC1–OC4). The old dummy O1–O3 seeds are removed; the opponent starts empty and summons its own cards (`types.ts`, `cardData.ts`, `gameStore.ts`).
- **Auto-run opponent turn** — reaching the player's End triggers `runOpponentTurn()`, which bumps the turn counter, flips `activePlayer`, and steps the opponent through Draw → Main → Battle → Resolution → End on timers before handing control back. The player always goes first; every timed step is guarded by `oppActive()` (`gameStore.ts`).
- **Bidirectional combat** — the opponent is now a first-class attacker: `oppAttackTargets` (O-slot → player A-slot), `declareOpponentAttacks()` (focus-fires the player's weakest/lowest-HP A-cards), and `beginOpponentResolution()` roll per attacker via the shared `diceRules`/`combatStats` and send destroyed player cards to the player graveyard.
- **Heuristic opponent AI** — `opponentMainPhase`/`opponentPlayStep` greedily play one card per type (A → C → B), re-reading state each play so a C-buff attaches to an A summoned earlier the same turn (C rolls `rollCBuff()`). Free summons only (no tribute/Commander this phase).
- **Hidden hand + reveal-on-set** — the opponent hand renders face-down; a played card reveals via the summon showcase and flies in from the hand using `MotionCard`'s new `from` prop (`opponentSummonFromPose()`).
- **Opponent draw rule** — `drawOpponentCards()` refills the opponent hand toward `HAND_TARGET` (min 1), staggered, matching the player rule (replacing a single-card draw).
- **Full opponent inspection** — click opponent A/B/C field cards to inspect them (`oppCardAtPoint` across O/OB/OC zones); both players' graveyard and replen piles open the pile browser (`PileSource` gains `opponentGraveyard`/`opponentReplen`). The hidden hand stays private.

#### Changed

- **Turn ownership is a per-field border** — the active player's field is outlined (thin, padded away from the on-card DMG/ACC plates) instead of a full-screen frame; the outline follows `activePlayer`.
- **Paced opponent plays** — plays are spaced one at a time (`OPP_PLAY_GAP_MS` between plays, chained at `OPP_PLAY_STEP_MS`) inside a dedicated Main window (`OPP_MAIN_DURATION_MS = 3 × OPP_PLAY_STEP_MS`), while Draw/Battle stay snappy at `OPP_PHASE_STEP_MS`. Each summon lifts, reveals, settles, then pauses.
- **Attack targeting accepts the whole A-C link** — `oppSlotAtPoint` resolves a click anywhere in an A-C link column to its O-slot, not just the A-card zone.
- **Opponent deck shrinks truthfully** — the opponent deck stack and hand deck-top render from the live `opponentDeck.length`; the cosmetic `OPP_DECK_COUNT` is removed.

#### Fixed

- **Linked C-card follows the player's A-card to the grave** — when the opponent destroys a player A-card, its linked C-card is now destroyed with it, matching the player-side rule (commit `2a0a5b1`).

#### Tests

- **139 tests green** — added opponent turn-loop and phase-timing coverage (fake timers over `OPP_PHASE_STEP_MS`/`OPP_PLAY_STEP_MS`/`OPP_MAIN_DURATION_MS`), bidirectional resolution/damage/death, AI play-step (one-per-type A→C→B, C-on-A, plays-nothing), and A-C-link targeting + specific-card inspection hit-tests (`gameStore.test.ts`, `hitTest.test.ts`).

### Everwar — Phase 6: Opponent Board, Combat Polish & Tribute Summoning ✅

> Phase 6 mirrors the field for an opponent, reworks the on-card stat tags and camera to read like Master Duel, and adds the level/tribute summoning system with a Commander card. Stack unchanged: TypeScript · React + Vite · Three.js / React Three Fiber v8 + drei · Zustand · @react-spring/three · Vitest.

#### Added

- **Mirrored opponent board** — the opponent gets the exact same multi-zone field mirrored across the table: deck/replen sit top-left, cards render upside-down, but the HP/DMG/ACC stat tags stay player-relative (right-side-up) so they're always readable. New `OpponentField.tsx`, `OpponentHand.tsx`, and shared `CardBack.tsx` (`src/render/`).
- **Opponent animations** — the opponent plays the same opening draw animation, and destroyed opponent A-cards travel to the opponent graveyard instead of vanishing.
- **Card-A summon levels** — every A-card carries a summon `level` (Ironclad 1, Ashborne 2, Emberfang 2, Warcry 3). Levels 1–2 set freely into any open A slot; **level 3 requires a tribute**.
- **Tribute summoning** — dropping a level-3 A-card opens a material-selection popup (reused pile-search styling) with a live `0/3` counter; you pick board A-cards whose levels sum to exactly 3. Confirming sends the materials **and their linked C-cards** to the replen pile, then summons. If you can't afford it, no gold slots appear and the drag no-ops. New `TributeModal.tsx` (`src/ui/`); rules in `slotRules.ts` (`requiresTribute`, `hasSubsetSum`, `canAffordTribute`, `boardMaterials`, `slotHighlightedForCard`, `canDropCard`); store actions `confirmTributeSummon` / `cancelTributeSummon`.
- **Commander card** — a 5th A-card, *Aurelian Warlord* (A5, Legendary), summoned by the same exactly-3 tribute rule, **but its materials go to the graveyard instead of replen**. Deck is now 13 cards (A:5, B:4, C:4). Level and a `★ COMMANDER ★` tag render on both the 3D card face (`CardView.tsx`) and the big inspection popup (`InspectionPanel.tsx`).

#### Changed

- **On-card stat layout** — the remaining-HP number and health bar now sit on **top** of each A-card with DMG/ACC below, split to opposite edges, matching a Master-Duel-style ATK/DEF read (`AZoneStats.tsx`, `StatOverlay.tsx`).
- **Camera** — flattened the board angle so the stat tags no longer skew or overlap the opponent's cards; added vertical spacing between the two boards (`GameScene.tsx`, `boardConfig.ts`, `layout.ts`).
- **"Shuffle into deck" now routes through replen** — B2's `graveyardIntoDeck` and any "shuffle back into deck" effect move cards (shuffled) into the **replen** pile, which itself folds back into the deck at End phase.
- **End-phase shuffle guard** — the deck only reshuffles at End when the replen pile is non-empty.

#### Tests

- **127 tests green** — added tribute-summon coverage (level rules, popup confirm/cancel, materials→replen, commander materials→graveyard), the graveyard→replen reroute, the empty-replen end-phase guard, and updated card-count assertions to 13 cards / A:5 (`gameStore.test.ts`, `cardData.test.ts`, `slotRules.test.ts`).

---

## [0.6.0] — 2026-08-23

### Everwar — Phase 5: Dice Combat, HP/Damage & Opponent Targeting ✅

> Phase 5 lays the full combat/rules layer on top of the Phase 4 turn loop: dice resolution with outcome bands, HP/DMG/ACC combat stats, damage application with death→graveyard, and player→opponent battle targeting.

#### Added

- **Dice combat rules** — a pure `diceRules.ts` module resolves each D20 roll into GLANCING / normal HIT / MISS / CRITICAL bands driven by the attacker's effective ACC, with a high-ACC auto-crit threshold.
- **Card combat stats (HP / DMG / ACC)** — a pure `combatStats.ts` folds C-card buffs into effective stats; floating HP/DMG/ACC plates render over each A column with an animated, color-banded HP bar.
- **Resolution combat** — each declared attacker rolls over its card, shows a HIT/MISS/GLANCING/CRITICAL outcome pop-up, then applies damage.
- **HP damage & death** — cards drained to 0 HP play a red-slash FX and leave the field; the End banner holds until destroy/travel animations finish.
- **Opponent targeting** — a mirrored opponent Vanguard row; click your A-card to aim (arrow rubber-bands to the cursor), valid opponent targets glow gold, click to lock. Multiple attackers may stack on one target; Resolution rolls per attacker and drains the target, which slashes and vanishes at 0 HP.
- **Double-click quick-place** — double-clicking a hovered hand card in Main auto-places it into the next legal slot for its type.

#### Tests

- Added `diceRules.test.ts` and `combatStats.test.ts` plus resolution/damage coverage in `gameStore.test.ts`.

---

## [0.5.0] — 2026-08-23

### Everwar — Phase 4: Turn Mechanics, Battle Declaration & Resolution Dice ✅

> Phase 4 introduces the turn/phase loop and the combat setup that Phase 5 builds on.

#### Added

- **Phase state machine** — Draw → Main → Battle → Resolution → End with a turn counter, a `TurnHud` strip + Next Phase button, and a `PhaseBanner` that slides in / holds / out on every phase change.
- **Draw & End automation** — Draw auto-draws to 6 (else 1) then advances; End folds the replen pile back into the deck and graveyards non-continuous B cards.
- **Phase-gated placement** — card placement is restricted to Main; manual deck-click draw is disabled.
- **Battle declaration** — click either linked A/C zone to declare that column's A card an attacker (gold outline across the whole column); only occupied A columns can attack.
- **Resolution dice** — each declared attacker rolls a D20 simultaneously in-scene over its A/C link area (face-snaps toward the camera on settle); values absorb into `lastRolls`, then auto-advance to End. Dice wait for the Resolution banner to clear before tumbling.
- **Linked-column drop** — dragging an A/C card highlights and accepts a drop on either zone of its linked column, resolving to the card's correct slot.

---

## [0.4.0] — 2026-08-22

### Everwar — Phase 3: Card Systems — Inspection, Piles, Abilities & Boosts ✅

> Phase 3 fleshes out the card model and the supporting piles: a rich card data model with click-to-inspect, a graveyard/replenish/shuffle pile system, floating A-card stat overlays, C-card boosts, B-card spell abilities, and a summon-reveal showcase. All local-only (no Player 2 yet).

#### Added

- **Card data model + inspection** — a full typed card model with a DOM `InspectionPanel` overlay (kept out of the 3D canvas so effect text stays crisp) and rich procedural card faces.
- **Destroy → graveyard** — occupied board cards travel to a new `graveyard` pile; destroying a Zone-A card also sends its linked Zone-C card in the same column pair.
- **Pile management** — a reusable `PileSearchModal` lists deck / graveyard / replen cards (click a tile to inspect); open it by clicking a pile on the board or via dev buttons (open state lives in the store). Replen mechanics send a random A (+ linked C) to the replenish pile; "disturb" sends the deck's top card to replen.
- **Animated shuffle** — a riffle animation (deck splits into two lifted piles then collapses back randomized) with a pure Fisher-Yates `shuffleArray` (injectable RNG); buttons fold replen, graveyard, or the hand into the deck and reshuffle.
- **A-zone stat overlays** — floating HP-bar / ATK / DEF plates centered over each A/C column pair; HP shown on cards and in the inspection panel.
- **C-card boosts** — C (Bulwark) cards gate on their linked A slot being occupied and roll a random stat boost when set; the overlay recolors grey/green/red by delta. C cards drop atk/def/hp entirely and show only the increase/decrease they grant.
- **B-card abilities** — B (Arcane) cards are spells with no combat stats, each carrying an on-play ability (draw 1, shuffle graveyard/replen into deck, draw 2) enacted after the summon showcase. Multi-card draws stagger (the next card leaves the deck only once the previous passes its flight midpoint).
- **Summon reveal** — a freshly set card pops up big & centered with a gold ripple, then flies into its slot (transient visual-only state).

#### Changed

- **`atk`/`def`/`hp` are now optional and A-only** — card face, inspection panel, and pile-search tiles render type-specific info.

---

## [0.3.0] — 2026-08-22

### Everwar — Phase 2: Game Board Setup ✅

> Phase 2 replaces the 3 generic placement slots with a typed, multi-zone player field and enforces card-type placement rules. Stack unchanged: TypeScript · React + Vite · Three.js / React Three Fiber v8 + drei · Zustand · @react-spring/three · Vitest.

#### Added

- **12-slot typed field** — three card families **A, B, C**, each with 4 column slots. Top row: four `[A | C]` pairs side by side (`A1 C1 … A4 C4`). Bottom row: four `B` slots, each centered on the x-midpoint of its paired A/C columns (`src/board/boardConfig.ts`, `src/state/cardData.ts`).
- **GRAVE and REPLEN placeholder zones** — labeled empty tiles with no behavior yet; rendered via `PLACEHOLDER_ZONES` in `boardConfig.ts` and `SlotView.tsx`.
- **Type-gated placement rule** — `canDrop` (and the new `validTargetSlots`) in `slotRules.ts` now require a card's type to match the target slot's type family. An empty C slot accepts a C card regardless of whether its paired A is filled.
- **Drag-time type highlight** — only matching-type empty slots glow gold during a drag; non-matching and filled slots never highlight (`SlotView.tsx` subscribes to `dragging` card type).
- **`CardType` discriminant in card id** — `SlotId` is a template literal type `` `${CardType}${SlotIndex}` `` so the accepted type is derivable from the id itself (`slotType(slotId)` in `types.ts`), with no parallel type map needed.
- **Card type letter on face** — `CardView.tsx` renders the card's A/B/C type letter instead of a number; cream look preserved.
- **Board/deck card visual scale** — `BOARD_CARD_SCALE = 0.72` in `boardConfig.ts`; `MotionCard.tsx` applies this scale to board- and deck-zone cards so the wide field fits at a Master-Duel-style smaller size while the hand stays full size. Scale is carried in the animation layer, not in the asset.
- **Interleaved 12-card deck** — `createInitialCards()` generates 4 each of A/B/C interleaved (`A,B,C,A,B,C,…`) so the opening hand of 5 is always type-mixed.
- **43 tests green** — new/updated tests cover typed cards, type-gated drops, all 12 slots hit-testing, and board grid geometry (`gameStore.test.ts`, `slotRules.test.ts`, `hitTest.test.ts`, `layout.test.ts`, `cardData.test.ts`, `poseSelectors.test.ts`).

#### Changed

- **Camera and hand anchor retuned** — `CAMERA_POSITION`, `CAMERA_TARGET`, and `HAND_ANCHOR` adjusted for the wider board; hand pushed toward the player so a hover-raised card clears the B row.
- **Row-zone alignment** — the A/C top row is horizontally aligned with the GRAVE zone; the B bottom row aligns with DECK and REPLEN.
- **`slotRules.ts`** — `canDrop` signature extended with a `cardType` parameter; old `getValidSlots` replaced by `validTargetSlots(board, cardType)`.
- **`types.ts`** — `CardType`, `SlotIndex`, `SlotId` added; `Card` gains a `type` field.
- **`cardData.ts`** — `createInitialCards()` produces 12 typed cards; `SLOT_IDS`, `DECK_SIZE`, `OPENING_HAND_SIZE` exported as constants.

---

### Harness

### Added
- **Fleet mode (auto-scaled parallel execution)** — the Orchestrator now automatically decides whether to run a fleet of parallel Coder ↔ Reviewer loops based on the work: engaged for large *and* shardable tasks (codebase deep-dive, large Finalize, broad refactor/migration, test backfill, multi-repo propagation), single-track for small or tightly-coupled work. Uses exclusive per-loop file ownership (conflict prevention by partition), proportional concurrency, and draft-PR-only rails (never merges). New `.agent/skills/fleet.md`, "Fleet Mode" section in `agents.md`, Constraint #25, Orchestrator routing row + "Automatic Fleet Scaling" section, README "Automatic Behaviors", and a fleet-economics note in `model-config.md`.
- `.project/STATE.md` — a live "where are we" snapshot (current gate, in-flight story, branch, last milestone) the Orchestrator maintains and `boot` reads first, so context recovery is instant instead of reconstructed from git log.
- `.agent/tools/harness-check.mjs` — a zero-dependency, cross-platform integrity checker (mode↔routing parity, skill frontmatter, referenced-path existence, contiguous constraint numbering). Wired into Boot and Nightwatch.
- README "Adopt this harness" quickstart — explicit *copy in → run `boot` first → vision → work the flow* onboarding.
- Categorized index over the Constraints list (by theme) without renumbering, so references stay stable as the list grows.

### Changed
- Finalize now treats **security** as a first-class audit dimension (injection, authz, secrets, unsafe deserialization, SSRF/path-traversal, supply-chain, sensitive-data exposure) in both `agents.md` and the Senior Coder role — was a single thin bullet.
- Skill auto-load scan now explicitly **excludes `README.md`** (it documents the format; it is not a loadable skill) in Constraint #4 and the skills README.
- Fixed the stale README structure diagram (removed a dead `.agent/vision/` path; added `.project/vision.md`, `STATE.md`, `backlog/`, and `.agent/tools/`).

## [0.2.0] — 2026-08-22

### Everwar — Phase 1: Card-Handling Vertical Slice ✅

> Phase 1 is the tactile 3D card-handling experience — no game rules, just the pure feel of picking up, dragging, and placing cards. Feel bar: Yu-Gi-Oh Master Duel. Stack: TypeScript · React + Vite · Three.js / React Three Fiber v8 + drei · Zustand · @react-spring/three · Vitest.

#### Added

- **Procedural card deck** — 10 placeholder cards numbered 1–10, rendered as thin beveled 3D meshes with a numbered face and a distinct back face (`src/cards/CardView.tsx`).
- **Opening staggered auto-deal** — on scene load, 5 cards pop off the deck into the hand with a 260 ms stagger per card (`src/render/OpeningDeal.tsx`). Guarded against React StrictMode double-invocation.
- **Camera-facing hand fan** — a fully view-plane-correct fan arc (`src/board/layout.ts`, `src/board/boardConfig.ts`). Each card's position is decomposed into RIGHT (horizontal spread), VIEW_UP (arc dip), and TO_CAMERA (depth layer) vectors — the depth term alone controls painter order, guaranteeing strict right-over-left occlusion with no z-fighting or ghosting. Fan compresses as the hand grows and spreads as it shrinks.
- **Hover-to-raise** — moving the pointer over a hand card lifts it straight up along the VIEW_UP axis by 50% of the card height as a selection hint. Does not affect drag priority or hand state.
- **Click-to-draw** — after the opening deal, clicking the deck draws one remaining card per click until exhausted. Deck click is guarded during an active drag.
- **Click-drag on board plane** — grab a hand card and drag it; the projected pointer position is tracked on the y = 0 board plane and drives the card's world position in real time.
- **Three placement slots with gold highlights** — `slotA`, `slotB`, `slotC` show a gold outline during a drag whenever they are empty. Filled slots never highlight.
- **Valid-drop snap** — releasing over an empty slot snaps the card to the slot pose (place-and-stay). Placed cards cannot be re-dragged in Phase 1. Hand reflows automatically.
- **Invalid-drop spring-back** — releasing over a filled slot, or outside all slots, leaves the card in the hand and springs it back to its fan pose.
- **Interruptible spring animation** — all visual motion is driven by `@react-spring/three` targeting poses derived directly from authoritative state. Retargeting mid-flight (e.g. grabbing a card during a reflow) is smooth by construction (`src/animation/MotionCard.tsx`, `src/animation/motionConfig.ts`).
- **Authoritative game store** — normalized Zustand vanilla store (`src/state/gameStore.ts`) with actions: `drawCard`, `beginDrag`, `updateDrag`, `hoverSlot`, `dropCard`, `returnToHand`, `hoverCard`, `reset`. State is the single source of truth; the animation layer only visualizes it.
- **DOM-driven input pipeline** — R3F's `onPointer*` events are unreliable in embedded canvas runtimes. The fix: `src/input/PointerControls.tsx` attaches `window` pointer listeners, `src/input/pickMath.ts` manually raycasts against authoritative poses using the camera from `src/input/threeAccess.ts` (populated by `src/render/ThreeBridge.tsx`). This is a permanent project constraint.
- **34 unit/regression tests** green (`npx vitest run`) — covering state transitions, draw order, slot rules, layout math, hit-testing, and pose selection.

#### Changed

- Input architecture reworked from attempted R3F `onPointer*` handlers to a fully DOM-driven pipeline. Files `DragLayer.tsx` and `DeckView.tsx` were removed; their responsibilities now live in `PointerControls.tsx`, `pickMath.ts`, `threeAccess.ts`, and `ThreeBridge.tsx`.

---

## [0.1.0] — 2026-08-17

First versioned baseline of the Agent Harness. Backfilled from 40 prior commits
(2026-07-06 → 2026-08-17) that were never logged — see
`.project/learnings/2026-08-17-changelog-gate-skipped.md`.

### Added — Agents & core workflow
- Six-agent gated workflow: Orchestrator, Planner, Senior Coder, Coder, Reviewer, Learner.
- Six flow gates (1 → 1.5 → 2 → 2.5 → 2.75 → 3) with the user as the merge gate (Gates 2.5 & 2.75).
- Per-agent model recommendations tuned for Opus 4.8 (`.agent/model-config.md`).
- Orchestrator personality (chill surf-bro) and the Agent Visibility Protocol (announce every handoff).

### Added — User-invoked modes
- **Boot** — run-first ingestion ritual: deep-read the harness + project, repo-type detection, harness integrity check, self-verifying Boot Report, commit to the workflow.
- **Finalize** — multi-Senior-Coder read-only codebase audit → one prioritized report.
- **Nightwatch** — scheduled trunk guardian: full suite + mutation on unchanged trunk, drafts fixes (never merges, never weakens a test), morning digest.
- **Retro** — process retrospective that mines logs + corrections and curates skills.
- **Grill Me** — Planner deep requirement interrogation.
- **Regroup** — Planner + Senior Coder joint review.
- **Hot-path** — lightweight route for small fixes.

### Added — Enforcement (Constraints #1–#24)
- Auto-engage Senior Coder on any code-related request — the user never prompts for it (#20).
- Regression guardrail — coupled unit + driver suites run green on every code change; opt-in mutation testing for high-risk modules (#21).
- No Orchestrator drift — delegation does not decay over long sessions (#22).
- Corrections are training data — captured automatically and promoted to skills (#23).
- Gate 3 never skipped — every landed change (incl. Orchestrator-direct harness edits) closes with the Learner: CHANGELOG + learnings (#24).
- Documentation-as-blocking-gate, mandatory review-loop logging, Planner proactive questioning, universal request routing, state tracking, "no shortcuts / workflow is law."

### Added — Skills system
- Skills auto-load by frontmatter (`name`/`description`/`load_when`/`upstream`) description match.
- Universal skills upstream to the `agent-harness` source-of-authority branch.
- Skills: `commit-and-push`, `senior-coder-checklist`, `harness-doc-merge`, `mutation-testing`, `nightwatch`, `boot`, `retro`, `changelog-and-learn`.

### Added — Structure
- `.agent/` (agents.md, roles, skills, model-config), `.project/` (vision, spec, planner-tasks, taskboard + architecture-log / reviewer-log / learnings / backlog / planning-sessions), `.client-docs/` (operator + technical).

### Changed
- Flattened `.project/vision/vision.md` → `.project/vision.md` so the three singular planning docs sit flat while folders stay reserved for multi-entry logs.
- Promotion model: `agent-harness` is the source of authority; `master` mirrors it (harness/workflow-only, identical tree).

### Removed
- Stripped the original lane-config application code to make the repo a generic, reusable harness; scrubbed stale untracked build artifacts from the worktree.