# Project State

> **The "where are we right now" file.** The Orchestrator keeps this current so any
> agent — or a fresh session, or a `boot` — can instantly recover context without
> reconstructing it from git log and checkpoints. Update it whenever the workflow
> state changes (gate transition, story start/finish, branch switch, milestone).
>
> This is a live status snapshot, NOT a log. Overwrite fields in place; history
> lives in `architecture-log/`, `reviewer-log/`, and `learnings/`.

| Field | Value |
|-------|-------|
| **Current phase / gate** | Everwar TCG · **Phase 8 "Fractured Front"** — card set, ability engine, two constructed decks, CPU AI and animation polish are on `main` (last released version **0.10.3**; animation polish + extra catalog abilities sit under `[Unreleased]` in `CHANGELOG.md`). A full playable match against the CPU works end to end |
| **Active branch** | `main` at `5455c6d` (merge of PR #9, CPU speed-up). Work happens on per-feature branches merged by PR |
| **In-flight** | **In PR:** the **dice change** (branch `npawlakel-dice-miss-half-damage`, `283c6e3`):
  - A miss deals half damage minus Armor. An Armor Bar soaks a miss without breaking.
  - A roll of 1 is a Fumble for 0 damage, replacing Glancing.
  - Misses aren't Hits, so on-hit effects don't trigger.

  `spec.md` §8 already describes these rules. **Planned:**
  - A **comeback / scoring change**.
  - Separate hit and miss damage per Hero, through an optional `missDmg` stat that defaults to half of `dmg` and builds on the dice miss rule ([#10](https://github.com/ncpawlak/everwar-tcg-v2/issues/10)).

  None of these is on `main` yet. `spec.md` describes `main`, except for §8 dice, which follows the in-PR rules and is flagged there |
| **Last milestone** | CPU speed-up (PR #9), after the animation polish (PR #8): Graphics Standard/High and Motion Full/Reduced toggles, summon god-rays, landing impacts, combat lunge/recoil and impact FX, destruction burst, battle targeting UX, hand playable rim and hover tilt, YOUR TURN / ENEMY TURN sweep |
| **Blocked on** | Nothing |
| **Next up** | Pick the next direction from the open plans above, or from the known gaps below |
| **Last updated** | 2026-12-08 — Orchestrator |

### What has shipped
- **Phases 1–7 (0.1.0–0.8.0):** tactile 3D card handling (fan, hover, drag, snap/return); a typed 12-slot field per side; inspection panel and pile browser; the Draw → Main → Battle → Resolution → End phase machine; d20 combat with HP/DMG/ACC; tribute summoning and Commanders; the opponent as a full second player with an auto-run turn and heuristic AI.
- **Phase 8 "Fractured Front" (0.9.0–0.10.3):**
  - 99-card catalog in code (59 Heroes, 20 Equipment, 20 Ability cards).
  - Two 40-card decks, **Echo Overwatch** (Coalition) and **Zero Hour** (Dictate). The start screen lets the player pick a deck and a CPU difficulty (Easy / Normal / Hard); the CPU plays the other deck. Unique cards are limited to 1 copy.
  - Mulligan, Armor and Armor Bars, Weapon / Armor / Loadout Equipment, the Set-turn attack rule, and scoring to 15 points.
  - Painted card faces, card backs and playmat.
  - Shared side-agnostic engines, so a card behaves the same for either side: spells (`spellEngine`), On-Set triggers (`onSetEngine`), activated abilities (`activationEngine`) and combat hooks (`combatHooks`).
  - Battle-phase Ability cards, and the rule that Equipment needs a linked Hero.
- **[Unreleased]:**
  - **Graphics: Standard/High** toggle (High adds bloom); **Motion: Full/Reduced** toggle.
  - **CPU speed-up** (PR #9): a ▶▶ **CPU 1×/2×/3×** pill next to Graphics and Motion, saved to localStorage. It only speeds up the timers on the CPU's turn (phase steps, plays, dice, End pause, and the CPU's phase banners). The CPU makes the same moves at any speed.
  - Summon god-rays, landing impact, combat lunge/recoil and impact FX, a destruction burst, and punchier damage numbers.
  - Battle targeting UX: reticles, attack arcs, attacker chips and a ready HUD.
  - A flashing gold rim on cards you can play now, plus hover tilt and glare.
  - A full-width turn-change sweep.
  - Abilities for catalog cards outside the two decklists (10x Scope, Wind Adjustments, Armor Piercing Rounds, Thermal Recon Drone, Deployable Cover, Battlefield Scavenge, Forward Intel, and others).

### Known gaps
- **No audio.** No sound effects or music.
- **No card art.** Card faces are procedural canvas textures (frame, emblem symbols, stats); there is no illustrated art.
- **Two selectable decks and no deckbuilder.** Only Echo Overwatch and Zero Hour can be picked. The Coalition "Arctic Vanguard" and Dictate "Iron Dictate" lists exist in `cardData.ts` but aren't offered.
- **CPU-only play.** No local or online multiplayer.
- **Mouse-only board.** No keyboard, touch or gamepad input; the keyboard only closes modals (Escape).
- **No deck-out.** Drawing from an empty deck does nothing; the game ends only on points.
- A few catalog ability lines are still unparsed: up to 20, set by the parse-coverage ratchet.

### Project snapshot
- **What:** Everwar, a browser 3D TCG played against a CPU. The feel bar is Yu-Gi-Oh! Master Duel. Current rules: [`spec.md`](./spec.md).
- **Stack:** TypeScript · React 18 + Vite 5 · Three.js / React Three Fiber 8 + drei · `@react-three/postprocessing` (optional bloom) · Zustand · `@react-spring/three` · Vitest.
- **Locked decisions:**
  - Browser-first (desktop later) · mouse-only · procedural card faces.
  - 12 typed slots per side (A/B/C × 4), with slot type encoded in the slot id.
  - Phase state machine Draw → Main → Battle → Resolution → End; the player always goes first.
  - Pure rules modules (`diceRules`, `armorCombat`, `combatStats`, `slotRules`, `targetLegality`).
  - Shared side-agnostic card engines in `src/cards/`.
  - Exact-level-sum tribute for Level 3+ Heroes and Commanders.
  - "Shuffle into deck" routes through the Replen pile.
  - Flashing UI means "you can act here"; solid means "this state is on".

## Notes
- The Orchestrator owns this file. If it's stale, resumption and `boot` degrade —
  keep it honest.
- For a **harness-authoring repo**, this tracks harness work; for a **downstream
  product repo**, it tracks the product's current cycle.
