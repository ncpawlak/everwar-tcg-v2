# Specification — Everwar TCG (current rules)

> This file describes the game **as implemented on `main`**. When code and this file
> disagree, the code wins and this file should be fixed. Sources of truth:
> `src/state/gameStore.ts` (turn flow, scoring), `src/state/cardData.ts` (catalog,
> decks), `src/state/diceRules.ts` (dice), `src/state/armorCombat.ts` (armor),
> `src/state/combatStats.ts` (stats, attack eligibility), `src/board/slotRules.ts`
> (placement, tribute), `src/ai/opponentAI.ts` (CPU).
>
> The original Phase 1 and Phase 2 specs (a 10-card handling slice and a 12-card
> typed board) are in git history. Per-phase plans are in `taskboard/` and
> `architecture-log/`; per-release changes are in `CHANGELOG.md`.

## 1. Objective

A browser 3D trading card game played against a CPU. The bar for feel and
animation is Yu-Gi-Oh! Master Duel. The first side to **15 points** wins.

## 2. Tech Stack

TypeScript · React 18 + Vite 5 · Three.js via React Three Fiber 8 + drei ·
`@react-three/postprocessing` (optional bloom) · Zustand (authoritative state;
animation only displays it) · `@react-spring/three` · Vitest. Browser-first; a
desktop wrapper can come later without a rewrite.

## 3. Cards

Three card families:

| Type | Family | Notes |
|------|--------|-------|
| **A** | **Hero** | Level 1–4, HP / DMG / ACC, flat Armor, Armor Bars, subtype (e.g. Infantry, Recon, Heavy, Medic, Engineer), allegiance (Coalition / Dictate), optional Unique and Commander flags, ability text |
| **B** | **Ability** | Timing **Main**, **Battle** or **Cont.** (continuous) |
| **C** | **Equipment** | Subtype Weapon / Armor / Loadout (Weapons also have a class: Assault, Precision, Suppressive or Breach); stat bonuses for the equipped Hero; optional Unique |

- **Catalog:** 99 cards: 59 Heroes, 20 Equipment, 20 Ability cards (`HERO_LIBRARY`, `EQUIPMENT_LIBRARY`, `ABILITY_LIBRARY`).
- **Special Hero:** a Level 3–4 Hero. **Normal Hero:** Level 1–2.
- **Commanders:** Gladiator, Snow Viper, Killswitch and Goliath, all Level 4.
- **Rarity** is cosmetic. Heroes follow level (1 Common, 2 Rare, 3 Epic, 4 Legendary); Equipment is Epic if Unique, otherwise Rare; Ability cards are Rare.
- **Disturb** (card text): send the top card of your Deck to Replen.

## 4. Decks and setup

- **Decks are 40 cards.** A decklist may hold **at most 1 copy of a Unique card**; building a deck with more throws an error.
- **Playable decks:** **Echo Overwatch** (Coalition: Echo and Recon precision) and **Zero Hour** (Dictate: Zero control). The game opens on a **Start menu** with **Play** and **Configure** (§12). Play leads to deck selection, which has a Back button. The player picks a deck and the CPU plays the other. Two more lists, "Arctic Vanguard" and "Iron Dictate", exist in `cardData.ts` but aren't offered. There is no deckbuilder.
- **Difficulty:** the player then picks **Easy**, **Normal** or **Hard** for the CPU (§10).
- **Opening:** nothing happens until both the deck and the difficulty are picked. Then both decks are **shuffled 3 times** (shown on the board), and both sides draw **5 cards** together. The player is offered **one mulligan**: Keep, or shuffle the hand back into the deck and draw 5 new cards. The CPU decides its own mulligan at the same moment (§10).
- **Coin flip for the first turn:** after the mulligan, a coin flip (shown as an animated coin) decides who takes turn 1. Either side can go first.

## 5. Board

Each side has **12 typed slots**: four columns of A, B and C.

```
   A1 C1   A2 C2   A3 C3   A4 C4        [GRAVE]
     B1      B2      B3      B4     [DECK] [REPLEN]
```

- The slot type is part of its id (`A1…A4`, `B1…B4`, `C1…C4`). The opponent's mirror uses `O1–O4` (Heroes), `OB1–OB4` and `OC1–OC4`.
- A card can only go into an **empty slot of its own type**.
- **Linked columns:** `Cn` is linked to `An` in the same column. Equipment in `Cn` belongs to the Hero in `An`:
  - An Equipment card can only be placed in `Cn` while `An` holds a Hero, unless its own text lets it stand alone (`equipStandsAlone`). Some Equipment also only fits matching Heroes ("can only be equipped to …").
  - When a Hero leaves the field (eliminated, or used as tribute material), its linked Equipment goes with it to the same pile. A Replen / Commit Set can keep one material's Equipment for the new Hero: after choosing materials, a second step lists their Equipment; pick 1 to keep, or Skip. The CPU keeps its best one.
  - When dragging an A or C card, hovering either slot in a column targets that card's own slot in the column. During Battle, clicking either slot of a column picks that column's Hero.
- **Piles:** Deck, Graveyard (GY) and Replen, for each side.

## 6. Turn structure

Phases: **Draw → Main → Battle → Resolution → End**, then control passes to the
other side. The turn counter goes up on every hand-over, so the player plays the
odd turns (1, 3, 5, …) and the CPU plays the even turns. The CPU turn runs on its own with paced plays (the speed can be raised, §11).

1. **Draw:** if the hand has fewer than **6** cards, draw up to 6; otherwise draw **1**. Draw then moves on to Main by itself. Drawing from an empty deck does nothing; there is no deck-out loss.
2. **Main:** Set Heroes, equip Equipment, play Main-timing Ability cards, use activated abilities.
3. **Battle:** declare attacks and play Battle-timing Ability cards. **The game's first turn (turn 1, whoever won the coin flip) has no Battle**: Main goes straight to End. The second side's first turn (turn 2) does have a Battle.
4. **Resolution:** attacks resolve **one at a time, in the order they were declared** (both video game and tabletop). Order is a tactic: for example, strip a target's Armor Bar with a weak hitter before the big hitter swings. All attackers' d20s (§8) are **rolled together** at the start of Resolution; then each attack strikes in order with its own roll, and its hit is applied before the next attacker strikes. A roll is read against the attacker's stats at the moment it strikes. A Hero reduced to 0 HP is **eliminated immediately** (it and its linked Equipment go to the GY and the attacker's side scores, §9), so later attackers see the updated field.
   - **Retarget:** if an attacker's declared target is already gone, its controller picks a new legal target or **Stands down** (the attack is spent). With no legal target, the attack fizzles. A Disruptive Precision strike on a Weapon that is gone fizzles.
   - The UI shows a #1/#2/#3 order badge on each attacker; the one resolving is highlighted. Re-aiming an attacker during Battle moves it to the end of the order.
   - The CPU declares in a tactical order on Normal and Hard (weakest hitter first, biggest hitter last); Easy keeps its slot order. The CPU retargets automatically to the lowest-HP legal Hero.
   If a Hero still has an attack left (from abilities) and there is a legal target, play goes back to Battle; otherwise it moves on to End.
5. **End:**
   - The side that just played scores the "no Heroes" check (§9).
   - Continuous end-of-turn effects resolve.
   - If the **Replen pile** has cards, it is **shuffled into the Deck**.
   - Non-continuous Ability cards on that side's B row go to the GY; Cont. cards stay.
   - End-of-turn counters and draws resolve (for example Scavenge The Dead).

## 7. Playing cards

### Heroes
- **Level 1–2 Heroes** are Set for free into any empty A slot.
- **Level 3–4 Heroes** need a tribute. Pick Heroes on your field whose **levels add up to at least** the new Hero's level, with no spare material: removing any one must leave the total short. So 2+2 pays for a level 3, but 2+2+2 or 3+1 doesn't (`meetsTributeLevel` / `tributeSetKind`). Where the materials go:
  - **Replen Set** (non-Commanders): the materials, with their linked Equipment, go to the **Replen pile**.
  - **Commit Set** (Commanders): the materials, with their linked Equipment, go to the **Graveyard**.
  - Some Heroes have Set permissions that change this:
    - "can be Normal Set" with no materials (Rapid Deployment) skips the tribute.
    - "can be Replen Set with N <subtype> Hero(es)" (e.g. Troop Lead) accepts N Heroes of that subtype at any level.
  - When a tribute is possible, every A/C column lights up, even a full board. Dropping the card opens material selection, then you pick an empty A slot.
- **A Hero Set this turn can't be used as a tribute material.**
- **Set-turn attack rule:** a Hero can't attack on the turn it was Set unless a **Weapon** is equipped to it, or an ability allows it (e.g. Shock Deployment).
- Some Heroes can't attack at all without a Weapon (`RULE.weaponRequired`).

### Equipment
Place it into the linked C slot of a Hero (§5). Its stat bonuses (HP / DMG / ACC /
Armor / Armor Bars, plus Medic-only HP) add to that Hero.

### Ability cards
- Play into an empty B slot during **your own** turn, in the matching window: **Main** cards in Main, **Battle** cards in Battle. **Cont.** cards stay on the field.
- A card that would do nothing right now (no legal target, a cost you can't pay, an unmet condition) can't be played, for either side. Playing in the wrong window shows a notice.
- "Only 1 … active at once" limits are enforced.

Abilities on Heroes, Equipment and Ability cards are parsed from their card text
(`src/abilities/parseAbility.ts`). They resolve through shared engines, so a card
works the same for the player and the CPU.

## 8. Combat

- **Declaring attacks:** pick a Hero that is able to attack, then an enemy Hero. A target can be illegal because it is untargetable, a forced target ("must target") applies, a pinned Moonrise Ambush target applies, or a High Ground target needs a Weapon (`targetLegality.ts`). Each Hero attacks once per turn unless an ability grants more (`maxAttacks`).
- **Dice:** one **d20** per attacker. The hit threshold is **t = ⌊ACC ÷ 10⌋** (ACC 70 hits on 7 or lower).

  | Roll | Outcome | Damage | Is a Hit? |
  |------|---------|----------------|-----------|
  | 20 | **Crit** (always) | 2 × DMG | Yes |
  | exactly t, Special Hero (Level 3–4) attacking | **Crit** | 2 × DMG | Yes |
  | 1 | **Fumble** | 0 | No |
  | 2 … t | **Normal** | DMG | Yes |
  | above t | **Miss** | Miss DMG (see below) | No |

- **Hits vs misses** (`isHit`): only normal hits and crits are **Hits**. A miss still does its Miss DMG, but it never triggers anything that needs a Hit: on-hit riders, finishers, Bunker Busting (break all bars), Disruptive Precision weapon strikes, or bar-ignoring abilities such as Anvil's. A fumble does nothing.
- **Armor** (`applyArmorToHit`), applied to each attack:
  - **Flat Armor** is subtracted from HP damage: `max(0, dmg − armor)`.
  - **Armor Bars** absorb whole attacks:
    - A **normal** hit breaks **1 bar** and deals **0** HP damage.
    - A **miss** is soaked completely by any intact bar, which **does not break**. With no bars, the miss deals its Miss DMG minus Armor.
    - A crit against **2+ bars** breaks **2 bars** and deals **0** HP damage.
    - A crit against **exactly 1 bar** breaks it and lets through a **normal (×1)** hit, minus Armor.
    - A crit against **0 bars** deals the full doubled damage, minus Armor.
    - A fumble changes nothing.
  - Abilities can change this:
    - Armor Piercing Rounds ignores bars and Armor, including on a miss: the Miss DMG goes straight to HP.
    - Anvil's normal hits ignore bars.
    - Tankwalker reduces damage from unarmed attackers.
    - Deployable Cover absorbs up to 40.
- **Elimination:** a Hero at **0 HP** is eliminated immediately after the attack that dropped it (Resolution is sequential, §7). It and its linked Equipment go to its owner's GY.
- **HP** is tracked per card, and a Hero that is not damaged has its full effective HP. Effective stats are base stats + Equipment + auras + turn buffs and debuffs (`combatStats.ts`).

### Per-Hero Miss DMG ([#10](https://github.com/ncpawlak/everwar-tcg-v2/issues/10))

Implemented in `diceRules.ts` (`baseMissDmg`, `outcomeDamage`, `resolveRoll`) and `combatStats.ts` (`missLine`).

- **Two damage stats.** Every Hero has a **DMG** (hit damage) and a **Miss DMG**.
  - Both are multiples of 10, and 0 ≤ Miss DMG ≤ DMG.
  - Card faces show both as `HIT/MISS`, for example `100/0` or `50/50`.
- **Damage by roll outcome:**
  - **Fumble:** 0.
  - **Miss:** Miss DMG.
  - **Normal hit:** DMG.
  - **Crit:** 2 × DMG.
- **Default Miss DMG** is DMG ÷ 2, rounded **down** to a multiple of 10 (DMG 70 → Miss DMG 30). This keeps all tabletop math in tens.
- **Modifiers apply to both values in full.** Equipment, auras and turn buffs or debuffs that change DMG change Miss DMG by the same amount, to a minimum of 0. Example: a 50/50 Hero with +20 DMG Equipment becomes 70/70.
- **Everything else about misses is unchanged.**
  - A miss is not a Hit.
  - An intact Armor Bar soaks a miss without breaking.
  - Flat Armor is subtracted.
  - Armor Piercing Rounds send Miss DMG straight to HP.
- **Design roles (guidelines):**
  - **Sniper:** Miss DMG 0, high DMG.
  - **Heavy:** Miss DMG about ¼ of DMG.
  - **Grazer:** Miss DMG = DMG, lower DMG.
  - When a card's Miss DMG moves away from the default, adjust its DMG so expected damage at its ACC stays about the same.
- **Data:**
  - A Miss DMG column in the stat sheet and in `cardData.ts`.
  - A Miss DMG field in the Configure builder.
  - The CPU scores attacks by kill chance and expected damage over every d20 outcome (`opponentAI.planAttacks`), not raw DMG.
- **Why:**
  - Each Hero rolls a single d20, so a 0-damage miss is a big swing. Under that older rule, 37% of rolls did nothing.
  - Per-Hero values keep chip damage while letting cards opt into all-or-nothing (snipers) or reliable (grazers) play.
  - A 6,000-game headless sim showed little change in overall balance: games about 0.3–0.6 half-turns shorter, with the comeback rate and the hero-lead effect unchanged.

## 9. Scoring and winning

- **Elimination in combat:** when a Hero is eliminated in Resolution, the attacking side scores **points equal to that Hero's level**. Heroes removed by Ability effects (e.g. Unfortunate Standoff) don't score.
- **Empty field:** when a side **ends its own turn with no Heroes** on its field, the **other side scores 3**. The check is skipped on turn 1 (the game's first turn, whoever takes it).
- **The first side to 15 points wins** (`WIN_POINTS`). All turn flow stops when someone wins.

## 10. CPU opponent

The CPU uses the same rules modules and card engines as the player. Difficulty sets how it decides:

| | Easy | Normal | Hard |
|---|------|--------|------|
| Mulligan | Never | If the hand has no free (Level 1–2) Hero | If the hand has fewer than 2 free Heroes |
| Plays per turn | At most one card of each type | Fills open columns, tribute Sets, equips, casts Ability cards (up to 12 plays) | As Normal, and only tributes when the new Hero is clearly better than the materials |
| Activated abilities | Never | Yes | Yes, with sharper value checks |
| Equipment | First card onto the first column it fits | Best card onto the Hero it suits best | As Normal, but a Weapon goes first to a Hero Set this turn so it can attack |
| Attacks | Same column, otherwise random | Takes a kill if it can, otherwise hits the lowest-HP target; attacks weakest hitter first | Focus fire: kills weighted by the target's level; attacks weakest hitter first, biggest last |

## 11. Presentation

- Painted procedural card faces, backs and playmat; there is no illustrated art. The hand stays full size; board cards are scaled down.
- **Graphics: Performance / Standard / High** toggle. Performance has no shadows and renders at 1× resolution. Standard uses PCF shadows with a 1024 map and renders at up to 1.25× resolution. High uses soft shadows with a 2048 map, renders at up to 1.5× resolution and adds half-resolution bloom (`?nofx` forces bloom off). **Motion: Full / Reduced** toggle (Reduced removes camera shake, shockwaves, hand tilt and banner slides). **CPU: 1× / 2× / 3×** (▶▶ pill) runs the CPU's turn faster: its phase steps, plays, dice, End pause and banners. The player's turn and the CPU's choices stay the same. All three settings are saved locally.
- UI rule: **flashing = you can act here**, **solid = a state is on**.
- **Dice tray:** a long wooden tray with a green felt floor sits in the gap between the two fields. The fields are spaced so the tray fits between them, and the camera is pulled back to fit everything.
  - **Attack dice** are thrown into the tray, never shown over the card. Every attacker's die on a side is thrown **at the same time**; once they settle, the attacks strike one at a time, and the die of the attack currently striking glows gold. All dice stay in the tray until Resolution ends. The dice are real numbered 3D d20s (1–20, opposite faces sum to 21) driven by **rigid-body physics** (Rapier, loaded lazily as wasm). The player's d20s (crimson) are thrown in from the right edge of the screen and the CPU's (navy) from the left, aimed at the attacking Hero's column. They lob in, tumble off the felt and the tray walls, and roll to a stop **within about a quarter of a card's width of that column** (about 1–1.4 s). Dice pass through each other, so a full volley never bunches up. Each throw is pre-simulated, and its aim is corrected and re-simulated until the die rests on its column. The store still decides every roll: each die is relabelled so whichever face comes to rest on top shows the rolled value. **The first attack strikes only after every die has settled** (the store waits for the simulated settle time; with no physics available it falls back to the 800 ms roll time). Once a die lands, the rolled number **pops up as large text above the die** (gold for 1 and 20; the striking die's number is slightly larger and gold-tinted), and the number on its top face glows gold. Each die casts a shadow on the felt. HIT / MISS / CRIT / FUMBLE still pops up over the attacker's card.
  - **Opening coin flip:** the coin rests in the tray, is tossed up, flips several times and lands back in the tray. It lands on the gold Everwar emblem when the player wins and on the red emblem when the CPU wins. A "You go first!" / "The CPU goes first" banner shows after it lands, and the coin disappears when turn 1 starts.
  - The coin toss is quick: about 1 s in the air and a ~0.9 s result beat. The CPU's dice playback and the strike wait both follow the CPU speed setting. **Reduced Motion** skips the throw and the flips and shows only the landed die (number already shown) or coin.
- FX: summon god-rays, landing impact, attack lunge and recoil, impact sparks, damage numbers, destruction burst, and a full-width turn-change sweep.
- **Input is mouse-only** (Escape closes modals). There is no audio.

## 12. Configure screen (card catalog and builder)

Opened from the Start menu (`src/ui/ConfigureScreen.tsx`, `src/catalog/`). Back returns to the menu.

- **Catalog table:** all 99 cards with their sheet columns (Name, Type, SubType/Timing, Allegiance/Class, Species, Level, HP, DMG, ACC, Armor Bars, Armor, Unique, Commander, Ability 1–3) plus code-only fields. Columns sort; rows filter by type, allegiance and status and can be searched. Clicking a row previews the card.
- **Card builder:** **+ New Card** creates a Hero, Equipment or Ability card with a live preview and validation:
  - Names must be unique and Levels are 1–4.
  - Commanders must be Level 4.
  - Weapons need a weapon class, and only Weapons can have one.

  Combo fields offer existing values and also accept new ones. Every row has **Edit**, **Delete** (with an inline confirm) and **Revert/Restore** for pending changes to built-in cards.
- **Persistence:** the card store is saved to `data/custom-cards.json` through the dev/preview-server endpoint `/__card-store`. When that endpoint isn't there (a static build), it falls back to localStorage.
- **Not playable:** new cards show as "Custom · not playable", and edits and removals of built-in cards show as pending. Matches still use only `src/state/cardData.ts`; the card store isn't read by the game, engines or AI.

## 13. Out of scope (today)

Audio · illustrated card art · playing custom or edited cards · deckbuilder or more selectable decks ·
multiplayer or networking · accounts · keyboard, touch or gamepad play · deck-out loss.
