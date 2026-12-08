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
- **Playable decks:** **Echo Overwatch** (Coalition: Echo and Recon precision) and **Zero Hour** (Dictate: Zero control). The player picks one on the start screen and the CPU plays the other. Two more lists, "Arctic Vanguard" and "Iron Dictate", exist in `cardData.ts` but aren't offered. There is no deckbuilder.
- **Difficulty:** the player then picks **Easy**, **Normal** or **Hard** for the CPU (§10).
- **Opening hand:** both decks are shuffled and each side gets **5 cards**. The player is offered **one mulligan**: Keep, or shuffle the hand back into the deck and draw 5 new cards. The CPU decides its own mulligan at the same moment (§10).
- **The player always takes the first turn.**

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
  - When a Hero leaves the field (eliminated, or used as tribute material), its linked Equipment goes with it to the same pile. A Replen / Commit Set can keep one material's Equipment for the new Hero.
  - When dragging an A or C card, hovering either slot in a column targets that card's own slot in the column. During Battle, clicking either slot of a column picks that column's Hero.
- **Piles:** Deck, Graveyard (GY) and Replen, for each side.

## 6. Turn structure

Phases: **Draw → Main → Battle → Resolution → End**, then control passes to the
other side. The turn counter goes up on every hand-over, so the player plays the
odd turns (1, 3, 5, …) and the CPU plays the even turns. The CPU turn runs on its own with paced plays (the speed can be raised, §11).

1. **Draw:** if the hand has fewer than **6** cards, draw up to 6; otherwise draw **1**. Draw then moves on to Main by itself. Drawing from an empty deck does nothing; there is no deck-out loss.
2. **Main:** Set Heroes, equip Equipment, play Main-timing Ability cards, use activated abilities.
3. **Battle:** declare attacks and play Battle-timing Ability cards. **The game's first turn (the player's turn 1) has no Battle**: Main goes straight to End. The CPU's first turn (turn 2) does have a Battle.
4. **Resolution:** each declared attacker rolls a d20 (§8) and its hits are applied. Eliminated Heroes and their linked Equipment go to the GY, and the attacker's side scores (§9). If a Hero still has an attack left (from abilities) and there is a legal target, play goes back to Battle; otherwise it moves on to End.
5. **End:**
   - The side that just played scores the "no Heroes" check (§9).
   - Continuous end-of-turn effects resolve.
   - If the **Replen pile** has cards, it is **shuffled into the Deck**.
   - Non-continuous Ability cards on that side's B row go to the GY; Cont. cards stay.
   - End-of-turn counters and draws resolve (for example Scavenge The Dead).

## 7. Playing cards

### Heroes
- **Level 1–2 Heroes** are Set for free into any empty A slot.
- **Level 3–4 Heroes** need a tribute. Pick Heroes on your field whose **levels add up to exactly** the new Hero's level (`hasSubsetSum` / `tributeSetKind`):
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
> **Dice change in PR:** the dice and armor rules below are from branch
> `npawlakel-dice-miss-half-damage` (commit `283c6e3`). Until that PR merges,
> `main` still uses the old rules: a roll of 1 is **Glancing** (×0.5, breaks 1 bar),
> a miss deals 0 damage, and any glancing hit counts as a Hit.

- **Dice:** one **d20** per attacker. The hit threshold is **t = ⌊ACC ÷ 10⌋** (ACC 70 hits on 7 or lower).

  | Roll | Outcome | DMG multiplier | Is a Hit? |
  |------|---------|----------------|-----------|
  | 20 | **Crit** (always) | ×2 | Yes |
  | exactly t, Special Hero (Level 3–4) attacking | **Crit** | ×2 | Yes |
  | 1 | **Fumble** | ×0 | No |
  | 2 … t | **Normal** | ×1 | Yes |
  | above t | **Miss** | ×0.5 | No |

- **Hits vs misses** (`isHit`): only normal hits and crits are **Hits**. A miss still does its half damage, but it never triggers anything that needs a Hit: on-hit riders, finishers, Bunker Busting (break all bars), Disruptive Precision weapon strikes, or bar-ignoring abilities such as Anvil's. A fumble does nothing.
- **Armor** (`applyArmorToHit`), applied to each attack:
  - **Flat Armor** is subtracted from HP damage: `max(0, dmg − armor)`.
  - **Armor Bars** absorb whole attacks:
    - A **normal** hit breaks **1 bar** and deals **0** HP damage.
    - A **miss** is soaked completely by any intact bar, which **does not break**. With no bars, the miss deals its half damage minus Armor.
    - A crit against **2+ bars** breaks **2 bars** and deals **0** HP damage.
    - A crit against **exactly 1 bar** breaks it and lets through a **normal (×1)** hit, minus Armor.
    - A crit against **0 bars** deals the full doubled damage, minus Armor.
    - A fumble changes nothing.
  - Abilities can change this:
    - Armor Piercing Rounds ignores bars and Armor, including on a miss: the half damage goes straight to HP.
    - Anvil's normal hits ignore bars.
    - Tankwalker reduces damage from unarmed attackers.
    - Deployable Cover absorbs up to 40.
- **Elimination:** a Hero at **0 HP** is eliminated at the end of Resolution. It and its linked Equipment go to its owner's GY.
- **HP** is tracked per card, and a Hero that is not damaged has its full effective HP. Effective stats are base stats + Equipment + auras + turn buffs and debuffs (`combatStats.ts`).

## 9. Scoring and winning

- **Elimination in combat:** when a Hero is eliminated in Resolution, the attacking side scores **points equal to that Hero's level**. Heroes removed by Ability effects (e.g. Unfortunate Standoff) don't score.
- **Empty field:** when a side **ends its own turn with no Heroes** on its field, the **other side scores 3**. The check is skipped on turn 1 (the player's first turn).
- **The first side to 15 points wins** (`WIN_POINTS`). All turn flow stops when someone wins.

## 10. CPU opponent

The CPU uses the same rules modules and card engines as the player. Difficulty sets how it decides:

| | Easy | Normal | Hard |
|---|------|--------|------|
| Mulligan | Never | If the hand has no free (Level 1–2) Hero | If the hand has fewer than 2 free Heroes |
| Plays per turn | At most one card of each type | Fills open columns, tribute Sets, equips, casts Ability cards (up to 12 plays) | As Normal, and only tributes when the new Hero is clearly better than the materials |
| Activated abilities | Never | Yes | Yes, with sharper value checks |
| Equipment | First card onto the first column it fits | Best card onto the Hero it suits best | As Normal, but a Weapon goes first to a Hero Set this turn so it can attack |
| Attacks | Same column, otherwise random | Takes a kill if it can, otherwise hits the lowest-HP target | Focus fire: strongest attackers first, kills weighted by the target's level |

## 11. Presentation

- Painted procedural card faces, backs and playmat; there is no illustrated art. The hand stays full size; board cards are scaled down.
- **Graphics: Standard / High** toggle (High adds half-resolution bloom; `?nofx` forces it off). **Motion: Full / Reduced** toggle (Reduced removes camera shake, shockwaves, hand tilt and banner slides). **CPU: 1× / 2× / 3×** (▶▶ pill) runs the CPU's turn faster: its phase steps, plays, dice, End pause and banners. The player's turn and the CPU's choices stay the same. All three settings are saved locally.
- UI rule: **flashing = you can act here**, **solid = a state is on**.
- FX: summon god-rays, landing impact, attack lunge and recoil, impact sparks, damage numbers, destruction burst, and a full-width turn-change sweep.
- **Input is mouse-only** (Escape closes modals). There is no audio.

## 12. Out of scope (today)

Audio · illustrated card art · deckbuilder or more selectable decks · multiplayer or
networking · accounts · keyboard, touch or gamepad play · deck-out loss.
