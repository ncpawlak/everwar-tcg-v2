import { createStore, type StoreApi } from 'zustand/vanilla';
import { planVolley } from './dicePhysics';
import type { Card, CardId, CardType, DeckId, DeckHold, DiceState, Difficulty, FieldHold, GameState, HandTarget, OppBSlotId, OppCSlotId, OppSlotId, PileSource, Phase, RollOutcome, RollResult, SlotId, SpellMemo, Vec3 } from './types';
import { createFxQueue, type FxQueue } from './fxQueue';
import { playerInputLocked } from './inputLock';
import { ABILITY_REGISTRY, runEffect } from './abilities';
import { createDeckState, createInitialState, OPENING_HAND_SIZE, otherDeck, PLAYABLE_DECKS } from './cardData';
import { equipValue, pickFreeHero, planAttacks, planEquip, planTribute, shouldMulligan, type TributePlan } from '../ai/opponentAI';
import { cheapestHandCard, counterCashIn, damageCounterBonus } from '../ai/chainAI';
import { canDropCard, requiresTribute, canAffordTribute, validTargetSlots, tributeSetKind, setThisTurn, equipStandsAlone } from '../board/slotRules';
import { shuffleArray } from './shuffle';
import {
  effectiveStats,
  opponentEffectiveStats,
  linkedCSlot,
  heroCanAttack,
  heroArmor,
  heroBars,
  heroMaxBars,
  unarmedReduction,
  linkedEquipment,
  slotEquipBonus,
} from './combatStats';
import { resolveRoll, isSpecialHero, isHit } from './diceRules';
import { applyArmorToHit } from './armorCombat';
import { parseAbilities, parseAbility } from '../abilities/parseAbility';
import {
  activationUsable,
  applyActivation,
  costOptions,
  costPick,
  holoMarkAcc,
  maxTargets,
  needsTarget,
  targetOptions,
} from '../cards/activationEngine';
import {
  applyHitRiders,
  canStrikeWeaponFor,
  cardOf,
  cpuPrefersWeaponStrike,
  enemyHeroesDowned,
  hitRiderPatch,
  moonriseGrant,
  newHitRiderAcc,
  coverReduction,
  overpowerPatch,
  pinnedTarget,
  scavengeDraws,
  unnervingCandidate,
  unconfirmedKillCandidate,
  unnervingSlot,
  unnervingTag,
  wingmanReturns,
} from '../cards/combatHooks';
import { cpuActivationPlan } from '../cards/activationAI';
import { counterAbility, topSpecialOfFamily } from '../abilities/counters';
import type { AbilityIR } from '../abilities/abilityIR';
import { onSentAbilities, pileActivatedAbilityFor } from '../abilities/pile';
import { combatHitAbilities, finisherEliminates, ignoresArmorBars } from '../abilities/combat';
import { RULE, abilityCardUnusable, echoLeadPenalty, equipAllowedOn, equipRestriction, highGroundAllows, legalTargets, playWindow, playerAbilityCardBlocked, playerCanPlayNow, wrongWindowNotice } from '../abilities/cardRules';
import { parseSpell, spellCostOptions, type SpellIR } from '../abilities/spells';
import { beginStep, finishStep, pierceTag, type StepResult } from '../cards/spellEngine';
import { cpuSpellPick, cpuSpellWorthIt } from '../cards/spellAI';
import { applyMaterialTrigger, applyOnSetAuto, applyOnSetPick, cpuOnSetPick, materialTriggers, onSetAutoUsable, onSetNeedsPick, onSetOptions, onSetTriggers, reorderDeckTop, type OnSetResult } from '../cards/onSetEngine';
import { slotOfHero, taggedThisTurn } from '../cards/sideView';
import { activateScavenge, continuousEndOfTurn, isKnownContinuous, targetDesignationMill } from '../cards/continuousCards';
import { continuousActivatableNow } from '../abilities/activated';
import { activePinSlot, targetLegality } from './targetLegality';
import type { SetKind } from '../abilities/abilityIR';
import { OPP_SLOT_IDS } from '../board/boardConfig';
import { MULTI_DRAW_STAGGER_MS, OPENING_DEAL_STAGGER_MS } from '../animation/motionConfig';

/** How long (ms) the deck stays split into two piles before collapsing back. */
export const SHUFFLE_SPREAD_MS = 300;

/** Opening: both Decks riffle this many times before the deal. */
export const OPENING_SHUFFLES = 3;
/** Opening: pause (ms) between riffles, and before the deal starts. */
export const OPENING_SHUFFLE_GAP_MS = 220;
/** Opening: how long (ms) the coin spins before it lands. */
export const COIN_FLIP_SPIN_MS = 1000;
/** Opening: how long (ms) the landed coin shows its result before turn 1. */
export const COIN_FLIP_RESULT_MS = 900;

/** How long (ms) a freshly set card is showcased over the field before it flies
 * down into its slot. */
export const SUMMON_SHOWCASE_MS = 800;

/** After the showcase, how long (ms) a Set Hero gets to land in its slot before
 *  its On-Set abilities fire. */
export const SET_LAND_MS = 500;

/** One queued card move in an ability sequence (a draw, a Disturb, a paid
 *  cost) — long enough for the card to land before the next one moves. */
export const SEQ_BEAT_MS = 550;

/** How long (ms) an activated ability is showcased (card pops to center with the
 *  amber ripple) before it springs back to its slot. */
export const ABILITY_SHOWCASE_MS = 950;

/** Beat (ms) to let a cost card's Hand→Replen glide read before the source
 *  Hero's activation showcase pops, so both animations are legible in sequence. */
export const ABILITY_COST_SEND_MS = 300;

/** Beat (ms) to let a Hero's send-to-pile travel land before its on-sent ability
 *  prompt pops, so the card is visibly in the pile when we ask about it. */
export const ON_SENT_PROMPT_MS = 550;

/** Target hand size the Draw phase fills up to (draws until this, else +1). */
export const HAND_TARGET = 6;

/** Base dwell (ms) the Draw phase lingers before auto-advancing to Main, on top
 * of the time its staggered draws take. Lets the Draw banner + draw animation
 * play before the phase changes. */
export const DRAW_PHASE_DWELL_MS = 900;

/** Faces on the battle die. */
export const DICE_SIDES = 20;
/** Fallback tumble time (ms) for a Resolution volley when no physics planner
 * is registered (headless); with physics dice the volley's real settle time is used. */
export const DICE_ROLL_MS = 800;
/** Beat (ms) on the settled volley before the first attack strikes. */
export const DICE_HOLD_MS = 600;
/**
 * Delay (ms) before the Resolution dice begin tumbling, so they wait for the
 * "Resolution Phase" banner to slide off screen first. Matches PhaseBanner's
 * ANIM_MS (1700) — keep in sync if that banner timing changes.
 */
export const RESOLUTION_ROLL_DELAY_MS = 1700;
/** How long (ms) the outcome-announcement pop-up (HIT / MISS / FUMBLE /
 * CRITICAL) stays above each attacker's stat plate after the dice vanish. */
export const OUTCOME_POPUP_MS = 1600;
/** Pause between one resolved attack and the next attack's strike. */
export const ATTACK_GAP_MS = 350;
/** CPU retarget: hold on the redrawn arrow before striking. */
export const RETARGET_PAUSE_MS = 700;
/** How long (ms) to hold in Resolution after doomed cards leave for the
 * graveyard, so their travel animation lands before the End banner starts.
 * Only applied when at least one card was destroyed this Resolution. */
export const GRAVEYARD_TRAVEL_MS = 650;

/** How long (ms) each of the opponent's auto-played phases dwells before the
 * next, during its turn. Kept ≥ the phase banner's animation length so each
 * phase announcement plays fully before the next one (Phase 7). Used for the
 * Draw and Battle phases; the Main phase gets its own longer window
 * (OPP_MAIN_DURATION_MS) to fit its paced, one-at-a-time card plays. */
export const OPP_PHASE_STEP_MS = 1800;

/** How long (ms) each opponent card reveal is showcased center-screen during its
 * Main phase before springing to its slot. Matches the player's summon showcase
 * so the opponent's plays read the same way (Phase 7 Slice 4b). */
export const OPP_PLAY_SHOWCASE_MS = 800;

/** Pause (ms) after a card has sprung to its slot before the opponent begins its
 * next play, so each summon/ability reads as a distinct, deliberate action
 * rather than cards dropping back-to-back (Phase 7 Slice 4b). */
export const OPP_PLAY_GAP_MS = 650;

/** Cadence (ms) between successive opponent plays: one full showcase plus the
 * pause after it. */
export const OPP_PLAY_STEP_MS = OPP_PLAY_SHOWCASE_MS + OPP_PLAY_GAP_MS;

/** Dwell (ms) after each visible step of a CPU Ability's effect (a draw, a
 *  search, a disturb, a destroy) so its animation finishes before the next
 *  step — or the CPU's next play — begins. */
export const OPP_EFFECT_STEP_MS = 1000;

/** Upper bound (ms) of the Easy CPU's Main phase: its maximum three paced plays
 * (A, C, B). Normal/Hard run longer; Battle always starts once plays finish — the last starts at 2×OPP_PLAY_STEP_MS
 * and clears one showcase later — with margin, so the whole row settles before
 * attacks are declared. */
export const OPP_MAIN_DURATION_MS = 3 * OPP_PLAY_STEP_MS;

/** Safety cap on CPU Main-phase plays per turn (Normal/Hard keep playing). */
export const OPP_MAX_PLAYS = 12;

/** How long (ms) the End phase dwells before auto-handing the turn to the other
 * player. Lets the End banner + B-discard/replen-shuffle cleanup play before the
 * turn flips. Applies to the player's End; the opponent's End is paced by
 * OPP_PHASE_STEP_MS inside its auto-turn (Phase 7). */
export const END_PHASE_DWELL_MS = 1400;

/** First side to this many points wins the match. */
let noticeSeq = 0;
/** A fresh toast payload (unique key so repeats re-show). */
/** Notice for an attack an Armor Bar absorbed (0 HP damage), or null. */
function armorBarNote(name: string | undefined, bars: number, hit: { hpDamage: number; barsBroken: number }, locked: boolean, outcome: RollOutcome): string | null {
  if (outcome === 'fumble' || bars <= 0 || hit.hpDamage > 0) return null;
  if (hit.barsBroken > 0 && !locked) return `${name}: Armor Bar broken — no damage`;
  return `${name}: Armor Bar absorbed the attack`;
}

export function makeNotice(text: string) {
  return { key: ++noticeSeq, text };
}

export const WIN_POINTS = 15;
/** Points the other side scores when a side ends its turn with no Heroes. */
export const EMPTY_FIELD_POINTS = 3;

/**
 * Authoritative Phase 1 game store. State transitions are immediate and
 * deterministic; the animation layer only visualizes the results.
 *
 * A factory (`createGameStore`) is exported so tests get isolated instances and
 * the React app shares one via the hook in `useGameStore.ts`.
 */

export interface GameActions {
  /** Move the top deck card into the hand. No-op when the deck is empty. */
  drawCard: () => void;
  /** Begin dragging a card that is currently in the hand. */
  beginDrag: (cardId: CardId) => void;
  /** Record the projected pointer position for the active drag. */
  updateDrag: (projectedPoint: Vec3) => void;
  /** Record the currently hovered slot during a drag. */
  hoverSlot: (slotId: SlotId | null) => void;
  /**
   * Resolve a drop. On a valid empty slot the card moves hand -> board;
   * otherwise it returns to its place in the hand.
   */
  dropCard: (cardId: CardId, slotId: SlotId | null) => void;
  /**
   * Main-phase quick-set: place a hand card into the next available legal slot
   * for its type (first slot in board order). No-op if the card can't be set
   * anywhere or it isn't the Main phase. Used by the double-click shortcut.
   */
  autoPlaceCard: (cardId: CardId) => void;
  /**
   * Confirm a pending level-3 tribute summon with the chosen material A-slots:
   * send those A-cards (and their linked C-cards) to the replen pile (or the
   * graveyard for Commanders). This frees up board slots, then hands off to a
   * slot-selection step (`pendingSummon`) where the player picks where to place
   * the card. No-op unless a tribute is pending and the selected materials'
   * levels sum exactly to the card's level.
   */
  /** `keepEquipSlot`: optionally keep 1 material's Equipment (its C slot) and
   *  move it onto the new Hero. */
  confirmTributeSummon: (materialSlots: SlotId[], keepEquipSlot?: SlotId | null) => void;
  /** Cancel a pending tribute summon; the card stays in hand. */
  cancelTributeSummon: () => void;
  /** Place a pending level-3+ summon (materials already consumed) into a chosen
   * open A slot. No-op unless a summon is pending and the slot is an empty A slot. */
  placePendingSummon: (slotId: SlotId) => void;
  /** Cancel the drag, leaving the card in its existing hand order. */
  returnToHand: (cardId: CardId) => void;
  /** Raise a hand card under the pointer (selection hint), or clear with null. */
  hoverCard: (cardId: CardId | null) => void;
  /** Open the expanded detail view for any existing card (hand, board, or a
   * pile-search window: deck/graveyard/replen), or close with null. */
  selectCard: (cardId: CardId | null) => void;
  /** Trigger an activated ability of a player board Hero by its ability index.
   * No-op unless it's the player's Main phase, the card is on the player's
   * board, the ability is an activated one, and (if once-per-turn) it hasn't
   * been used this turn. */
  activateAbility: (cardId: CardId, abilityIndex: number) => void;
  /** Activate a face-up player Continuous Ability Card (Battlefield Scavenge).
   *  No-op unless `continuousActivatableNow`. */
  activateContinuous: (cardId: CardId) => void;
  /** During an ability's `cost` step, pay with the picked card(s) (from the
   *  Hand, Replen or field, per the cost) and advance to the `target` step or
   *  resolve. No-op unless the pick is legal for the cost. */
  chooseAbilityCost: (cardIds: CardId | CardId[]) => void;
  /** During an ability's `target` step, choose the target Hero and resolve the
   *  ability: pay the staged cost, apply the buff, mark it used, and fire the
   *  showcase. No-op unless a target selection is pending and the card is legal. */
  chooseAbilityTarget: (cardId: CardId) => void;
  /** Abort an in-progress activated ability, reverting any staged cost. */
  cancelAbilityTargeting: () => void;
  /** Resolve a pending on-sent pile ability prompt: `true` uses the ability
   *  (applies its effect + fires the showcase), `false` declines. No-op unless a
   *  prompt is pending. */
  resolveAbilityPrompt: (accept: boolean) => void;
  /** Resolve an open On-Set choice: a card id applies the effect to it; null
   *  skips the (optional) ability. No-op unless a choice is open. */
  resolveOnSetChoice: (cardId: CardId | null) => void;
  /** Pay a B card's Hand cost with `cardId`, then resolve the rest of the spell. */
  resolveSpellCost: (cardId: CardId) => void;
  /** Resolve the open `spellChoice` with the picked card and resume the spell. */
  /** Pick for the open spell choice; null declines an optional one. */
  resolveSpellChoice: (cardId: CardId | null) => void;
  /** Close the CPU reveal popup and let the CPU's turn continue. */
  closeOpponentReveal: () => void;
  /** Multi-target pick for an activated ability (Heavy Suppression: up to 2). */
  chooseAbilityTargets: (cardIds: CardId[]) => void;
  /** Answer the open optional counter-threshold prompt (Devil Dog Reinforcement). */
  resolveCounterPrompt: (accept: boolean) => void;
  /** Trigger a Hero's in-pile activated ability from the pile it sits in (e.g.
   *  return it to the Hand). No-op unless it is the player's Main phase, the card
   *  is in a player pile, and it has a matching pile-activated ability. */
  activatePileAbility: (cardId: CardId) => void;
  /** Resolve a paused Bunker Busting prompt: `true` wipes all Armor Bars on the
   *  struck Hero and inflicts no damage, `false` applies normal armor math. Either
   *  way Resolution resumes with the remaining attackers. No-op unless a combat
   *  prompt is pending. */
  resolveCombatPrompt: (accept: boolean) => void;
  /**
   * Temp Phase 3 mechanic (no Player 2 yet): "destroy" a random occupied zone-A
   * slot — send its card to the graveyard, along with the linked zone-C card in
   * the same column pair (A1↔C1…A4↔C4) if that slot is occupied. No-op when no A
   * slot holds a card.
   */
  destroyZoneA: () => void;
  /**
   * Temp Phase 3 mechanic: "destroy" a random occupied zone-B slot — send its
   * card to the graveyard. Zone B has no links, so only the one card moves.
   * No-op when no B slot holds a card.
   */
  destroyZoneB: () => void;
  /**
   * Temp Phase 3 mechanic: send a random occupied zone-A slot's card to the
   * replenish pile, along with the linked zone-C card in the same column pair
   * (A1↔C1…A4↔C4) if occupied. No-op when no A slot holds a card.
   */
  replenZoneA: () => void;
  /**
   * Temp Phase 3 "disturb" mechanic: send the top card of the deck to the
   * replenish pile. No-op when the deck is empty.
   */
  disturbDeck: () => void;
  /**
   * Shuffle the deck with a riffle animation: the deck splits into two lifted
   * piles, then collapses back in a randomized order. No-op while a shuffle is
   * already running.
   */
  shuffleDeck: () => void;
  /** Move the whole replenish pile into the deck, then shuffle (animated). */
  replenIntoDeck: () => void;
  /** "Shuffle graveyard into deck" — routes the graveyard into the replen pile
   * (shuffled). Replen itself folds back into the deck at End. */
  graveyardIntoDeck: () => void;
  /** Return the whole hand to the deck, then shuffle (animated). */
  handIntoDeck: () => void;
  /** Open the pile-search pop-up for a pile (deck/graveyard/replen). Opened by
   * a dev button or by clicking the pile on the board. */
  openPileSearch: (source: PileSource) => void;
  /** Close the pile-search pop-up. */
  closePileSearch: () => void;
  /**
   * Enter the Draw phase of the current turn: announce it, draw up to the hand
   * target (else +1), then auto-advance to Main. Called once at game start (by
   * the opening deal) and again at the top of every later turn via advancePhase.
   */
  beginDrawPhase: () => void;
  /** Start screen: lock in the CPU difficulty (first pick wins). */
  chooseDifficulty: (d: Difficulty) => void;
  /** Start screen: pick the player's deck (first pick wins, before the
   *  difficulty). Rebuilds both draw piles; the CPU gets the other deck. */
  chooseDeck: (id: DeckId) => void;
  /** After the opening deal: open the Keep/Mulligan prompt (once per game). */
  offerMulligan: () => void;
  /**
   * Resolve the opening prompt. `take` shuffles the hand into the Deck and
   * redraws the opening hand; the CPU makes its own call by difficulty. Turn 1's
   * Draw phase begins once the hand is settled.
   */
  resolveMulligan: (take: boolean) => void;
  /**
   * Advance to the next phase when the player clicks the field's phase button.
   * Main→Battle→Resolution→End, and End→next turn's Draw (turn increments). Draw
   * and Resolution advance themselves automatically, so this is a no-op then.
   */
  advancePhase: () => void;
  /**
   * Battle phase: pick one of your occupied A-slot cards to attack with, entering
   * "aiming" mode (the source glows and the opponent row becomes selectable). If
   * the same source is already aiming, this cancels aiming. Beginning a new aim
   * clears that source's previous target. No-op outside Battle, on non-A slots,
   * or on empty A slots.
   */
  aimAttack: (slotId: SlotId) => void;
  /**
   * Battle phase: while a source A-slot is aiming, lock its attack onto the given
   * opponent slot (must hold a card). Records the target and exits aiming.
   * Multiple sources may target the same opponent. No-op if nothing is aiming or
   * the opponent slot is empty.
   */
  /** `weapon`: Disruptive Precision — strike the column's equipped Weapon. */
  assignTarget: (oppSlot: OppSlotId, weapon?: boolean) => void;
  /** Cancel the in-progress aim without assigning a target (Battle phase). */
  cancelTargeting: () => void;
  /** Mid-Resolution: the retargeting attacker declines to pick a new target.
   *  The attack is spent and Resolution moves on. */
  standDown: () => void;
  /** Update the live board-plane point the aiming arrow follows (Battle phase,
   * while aiming). Ignored when nothing is aiming. */
  setAimPoint: (point: Vec3) => void;
  /** Reset to a fresh initial state (used by tests and restart). */
  reset: () => void;
}

export type GameStore = GameState & GameActions;

/** How a Hero was just Set, for its On-Set and used-as-material triggers. */
type SetInfo = { kind: SetKind; materials: number; materialIds?: CardId[] };

export interface GameStoreOptions {
  /** CPU speed-up multiplier (≥ 1), read live. Defaults to 1×. */
  cpuSpeed?: () => number;
}

export function createGameStore(
  initial: GameState = createInitialState(),
  options: GameStoreOptions = {},
): StoreApi<GameStore> {
  const fxq = createFxQueue();
  /** Bumped by `reset` so a pending opening shuffle / deal / coin flip dies. */
  let openingEpoch = 0;
  const store = createStore<GameStore>((set, get) => {
    /** Current CPU speed-up factor while the opponent's turn runs, else 1. */
    const cpuPace = () =>
      get().activePlayer === 'opponent' ? Math.max(1, options.cpuSpeed?.() ?? 1) : 1;
    // CPU speed-up: shadows the global so every delay scheduled during the
    // opponent's auto-turn (phase steps, plays, dice, End dwell) runs
    // `cpuPace()`× faster. The player's own turn keeps its normal pacing.
    const setTimeout = (fn: () => void, ms = 0) => globalThis.setTimeout(fn, ms / cpuPace());
    fxq.setPace(cpuPace);
    // Mirror the queue's busy flag into state (deferred so it never lands inside
    // another `set` that spreads the old state over it).
    fxq.onBusyChange(() => queueMicrotask(() => {
      if (get().fxBusy !== fxq.busy()) set({ fxBusy: fxq.busy() });
    }));
    /** Engine-wide: the player can't start an action while effects animate. */
    const inputLocked = () => fxq.busy() || playerInputLocked(get());
    /** Run one CPU effect step, holding its visuals for their own queued beat. */
    const fxStep = (step: () => boolean | void) => fxq.capture(step);
    /** After at least `ms`, once queued visuals have finished, run `fn`. */
    const afterFx = (ms: number, fn: () => void) => setTimeout(() => fxq.whenIdle(fn), ms);

    /**
     * Start an animated shuffle. `gather` optionally folds other cards (a pile
     * or the hand) into the deck first; the deck then spreads into two piles and
     * collapses back randomized after SHUFFLE_SPREAD_MS. No-op if already
     * shuffling.
     */
    const beginShuffle = (gather?: (s: GameStore) => Partial<GameState>) => {
      if (get().deckSpread) return;
      set((s) => ({ ...s, ...(gather ? gather(s) : {}), deckSpread: true }));
      setTimeout(() => {
        set((s) => ({ ...s, deck: shuffleArray(s.deck), deckSpread: false }));
      }, SHUFFLE_SPREAD_MS);
    };

      /**
       * Draw `n` cards with a stagger so they pop off the deck one at a time: the
       * next card is drawn once the previous is past the midpoint of its flight to
       * the hand (see MULTI_DRAW_STAGGER_MS), rather than all at once.
       */
      const drawStaggered = (n: number) => {
        get().drawCard();
        for (let i = 1; i < n; i++) {
          setTimeout(() => get().drawCard(), i * MULTI_DRAW_STAGGER_MS);
        }
      };

      /** Ability draws: each card is its own queued beat, after earlier effects. */
      const queueDraws = (n: number) => {
        for (let i = 0; i < n; i++) fxq.enqueue({ ms: SEQ_BEAT_MS, start: () => get().drawCard() });
      };

      /**
       * Resolve a B-card's on-play ability by delegating to the matching deck/hand
       * action. Called after the summon showcase so the effect reads as the card
       * "activating" once it lands.
       */
      /**
       * Resolve a card's `on-set` ability through the Phase 8 ability engine.
       * Looks the ability up in the registry, ignores anything whose timing is
       * not `on-set`, and runs its effect via the pure dispatcher — the store
       * supplies the side-effecting callbacks. Called after the summon showcase
       * so the effect reads as the card "activating" once it lands.
       */
      const enactOnSetAbility = (abilityId: string) => {
        const ability = ABILITY_REGISTRY[abilityId];
        if (!ability || ability.timing !== 'on-set') return;
        const actions = get();
        runEffect(ability.effect, {
          draw: (count) => drawStaggered(count),
          shuffleZoneIntoDeck: (zone) =>
            zone === 'graveyard' ? actions.graveyardIntoDeck() : actions.replenIntoDeck(),
        });
      };

      /** Disconnected Comms / Comm Jam, or a card that would do nothing (no
       *  legal target / unpayable cost): true (with a notice) when this Ability
       *  Card can't be played now. */
      const abilityCardGated = (card: Card): boolean => {
        const why = playerAbilityCardBlocked(get(), card);
        if (why) set({ notice: makeNotice(why) });
        return !!why;
      };

      /**
       * Commit a validated placement: move the card hand -> board, roll a C
       * card's boost, kick off the summon showcase, and resolve a B card's
       * ability once the showcase clears. Assumes `slotId` is already known-legal
       * for the card. Shared by the drag-drop and double-click quick-set paths.
       */
      const commitPlacement = (
        cardId: CardId,
        cardType: CardType,
        slotId: SlotId,
        setInfo: SetInfo = { kind: 'normal', materials: 0 },
      ) => {
        const s = get();
        // A B card's on-play ability resolves once its showcase finishes.
        const ability = cardType === 'B' ? s.cardsById[cardId]?.ability : undefined;
        // Overpower: each Ability Card activated gives +30 ACC this turn.
        if (cardType === 'B') set((st) => ({ abilityCardsPlayed: s.abilityCardsPlayed + 1, ...overpowerPatch(st, 'player') }));
        set({
          hand: s.hand.filter((id) => id !== cardId),
          board: { ...s.board, [slotId]: cardId },
          dragging: null,
          // Kick off the summon reveal: the card is already placed, but its pose
          // is redirected to the big centered showcase until this clears.
          summon: { cardId, slotId },
        });
        setTimeout(() => {
          set((st) =>
            st.summon && st.summon.cardId === cardId ? { ...st, summon: null } : st,
          );
          const spell = cardType === 'B' ? parseSpell(get().cardsById[cardId]?.effect) : null;
          if (spell) castSpell(cardId, spell);
          else if (ability) enactOnSetAbility(ability);
          // Let the Hero land in its slot before its On-Set abilities fire.
          if (cardType === 'A') setTimeout(() => runOnSetTriggers(cardId, slotId, setInfo), SET_LAND_MS);
        }, SUMMON_SHOWCASE_MS);
      };

      /**
       * End-phase resolution (fires on ENTERING End): shuffle the replen pile
       * back into the deck ONLY when it holds cards (an empty replen leaves the
       * deck untouched — no needless shuffle), then send every non-continuous B
       * card on the field to the graveyard. Continuous B cards stay put.
       */
      const awardPoints = (side: 'player' | 'opponent', amount: number) => {
        if (amount <= 0 || get().winner) return;
        set((s) => {
          const points = { ...s.points, [side]: s.points[side] + amount };
          return { points, winner: points[side] >= WIN_POINTS ? side : null };
        });
      };

      /** Ending a turn (after turn 1) with no Heroes gives the other side points. */
      const scoreEmptyField = (side: 'player' | 'opponent') => {
        const s = get();
        if (s.turn <= 1) return;
        const board: Record<string, CardId | null> = side === 'player' ? s.board : s.opponentBoard;
        const hasHero = Object.entries(board).some(([k, id]) => id && (side === 'opponent' || k[0] === 'A'));
        if (!hasHero) awardPoints(side === 'player' ? 'opponent' : 'player', EMPTY_FIELD_POINTS);
      };

      /**
       * End-of-turn cleanup, both sides: each non-continuous Ability Card leaves
       * its B slot for the GY on its own queued beat (left to right), so it
       * visibly travels there instead of vanishing during the Replen shuffle.
       */
      const sweepEndAbilityCards = (side: 'player' | 'opponent') => {
        const slots = side === 'player' ? (['B1', 'B2', 'B3', 'B4'] as const) : (['OB1', 'OB2', 'OB3', 'OB4'] as const);
        for (const slot of slots) {
          fxq.capture(() =>
            set((s) => {
              if (side === 'player') {
                const id = s.board[slot as SlotId];
                if (!id || s.cardsById[id]?.continuous) return s;
                return { ...s, board: { ...s.board, [slot]: null }, graveyard: [...s.graveyard, id] };
              }
              const id = s.opponentBBoard[slot as OppBSlotId];
              if (!id || s.opponentCards[id]?.continuous) return s;
              return {
                ...s,
                opponentBBoard: { ...s.opponentBBoard, [slot]: null },
                opponentGraveyard: [...s.opponentGraveyard, id],
              };
            }),
          );
        }
      };

      const runEndPhase = () => {
        scoreEmptyField('player');
        {
          const cont = continuousEndOfTurn(get(), 'player');
          if (cont.notices.length) set({ ...cont.patch, notice: makeNotice(cont.notices.join(' · ')) });
        }
        if (get().replen.length > 0) get().replenIntoDeck();
        sweepEndAbilityCards('player');
        // Scavenge The Dead (Ogre): draw 1 per enemy Hero eliminated/destroyed this turn, max 2.
        {
          const sc = scavengeDraws(get(), 'player');
          if (sc) {
            set({ notice: makeNotice(`Scavenge The Dead — draw ${sc.n}`) });
            playShowcase(sc.heroId, 'Scavenge The Dead');
            drawStaggered(sc.n);
          }
          set({ enemyDownThisTurn: 0 });
        }
        // "At the end of your turn, place 1 counter on this Hero."
        const reached: CardId[] = [];
        set((s) => {
          const counters = { ...s.counters };
          let any = false;
          for (const slot of ['A1', 'A2', 'A3', 'A4'] as SlotId[]) {
            const id = s.board[slot];
            const ca = id ? counterAbility(s.cardsById[id]) : null;
            if (!id || !ca || ca.effect.gain !== 'endOfTurn') continue;
            counters[id] = (counters[id] ?? 0) + 1;
            any = true;
            if (counters[id] === ca.effect.threshold) reached.push(id);
          }
          return any ? { counters } : {};
        });
        counterQueue.push(...reached);
        nextCounterThreshold();
      };

      /** Player Heroes whose counters just reached their threshold, resolved one
       *  at a time (optional ones ask via `counterPrompt`). */
      const counterQueue: CardId[] = [];
      const nextCounterThreshold = () => {
        while (counterQueue.length) {
          const id = counterQueue.shift()!;
          const s = get();
          const ca = counterAbility(s.cardsById[id]);
          if (!ca || !Object.values(s.board).includes(id)) continue;
          if (ca.ir.optional) {
            if (topSpecialOfFamily(s.deck, s.cardsById, ca.effect.setFamily) < 0) {
              set({ notice: makeNotice(`${ca.ir.name}: no "${ca.effect.setFamily}" Special Hero left in your Deck`) });
              continue;
            }
            set({ counterPrompt: { cardId: id, abilityName: ca.ir.name } });
            return;
          }
          counterTransform('player', id);
        }
      };

      /**
       * Counter threshold payoff: send the Hero (and its linked Equipment) to
       * its pile, Normal Set the top matching Special Hero from the Deck into the
       * vacated slot, then Disturb the Deck.
       */
      const counterTransform = (side: 'player' | 'opponent', cardId: CardId) => {
        const s = get();
        if (side === 'player') {
          const slot = (['A1', 'A2', 'A3', 'A4'] as SlotId[]).find((a) => s.board[a] === cardId);
          const ca = counterAbility(s.cardsById[cardId]);
          if (!slot || !ca) return;
          const board = { ...s.board, [slot]: null };
          const sent: CardId[] = [cardId];
          const cSlot = linkedCSlot(slot);
          if (board[cSlot]) {
            sent.push(board[cSlot]!);
            board[cSlot] = null;
          }
          const pile = ca.effect.sendTo;
          set(pile === 'graveyard' ? { board, graveyard: [...s.graveyard, ...sent] } : { board, replen: [...s.replen, ...sent] });
          scheduleOnSentPrompt(sent, pile);
          const st = get();
          const idx = topSpecialOfFamily(st.deck, st.cardsById, ca.effect.setFamily);
          if (idx >= 0) {
            const heroId = st.deck[idx];
            set({ deck: st.deck.filter((_, i) => i !== idx) });
            commitPlacement(heroId, 'A', slot);
          } else {
            set({ notice: makeNotice(`No "${ca.effect.setFamily}" Special Hero left in your Deck`) });
          }
          get().disturbDeck();
          return;
        }
        const slot = OPP_SLOT_IDS.find((o) => s.opponentBoard[o] === cardId);
        const ca = counterAbility(s.opponentCards[cardId]);
        if (!slot || !ca) return;
        const opponentBoard = { ...s.opponentBoard, [slot]: null };
        const opponentCBoard = { ...s.opponentCBoard };
        const sent: CardId[] = [cardId];
        const ocSlot = `OC${slot[1]}` as OppCSlotId;
        if (opponentCBoard[ocSlot]) {
          sent.push(opponentCBoard[ocSlot]!);
          opponentCBoard[ocSlot] = null;
        }
        let opponentDeck = [...s.opponentDeck];
        const idx = topSpecialOfFamily(opponentDeck, s.opponentCards, ca.effect.setFamily);
        const heroId = idx >= 0 ? opponentDeck[idx] : null;
        if (heroId) {
          opponentDeck = opponentDeck.filter((_, i) => i !== idx);
          opponentBoard[slot] = heroId;
        }
        const disturbed = opponentDeck.length ? [opponentDeck.pop()!] : [];
        set({
          opponentBoard,
          opponentCBoard,
          opponentDeck,
          ...(ca.effect.sendTo === 'graveyard'
            ? { opponentGraveyard: [...s.opponentGraveyard, ...sent], opponentReplen: [...s.opponentReplen, ...disturbed] }
            : { opponentReplen: [...s.opponentReplen, ...sent, ...disturbed] }),
          ...(heroId ? { oppSummon: { cardId: heroId, slotId: slot } } : {}),
        });
        if (heroId) revealOppCard(heroId);
      };

      /**
       * Apply ONE attacker's already-rolled hit to the opponent. Reads the live
       * store, mutates copies, and commits. `bunkerBust=true` means the player
       * accepted Snow Viper's Bunker Busting Round on this hit: wipe every Armor
       * Bar on the target, deal no HP damage, and mark the ability used this turn.
       * Otherwise Hidden Finisher is checked first (a low-HP Normal Hero is sent
       * straight to the Graveyard, ignoring armor); failing that, normal armor
       * math applies. A miss deals only its Miss DMG through armor (bars soak it
       * without breaking; no riders / finishers / weapon strike). A fumble (or a
       * vacated target) is a no-op.
       */
      const applyCombatHit = (src: SlotId, bunkerBust: boolean) => {
        set((s) => {
          const result = s.resolutionResults[src];
          const targetSlot = s.attackTargets[src] as OppSlotId | null | undefined;
          if (!result || result.outcome === 'fumble' || !targetSlot) return {};
          const oppId = s.opponentBoard[targetSlot];
          if (!oppId) return {};
          const defCard = s.opponentCards[oppId];
          const maxHp = opponentEffectiveStats(s, targetSlot).hp.value;
          const currentHp = { ...s.currentHp };
          const currentArmorBars = { ...s.currentArmorBars };
          const damagePopups = { ...s.damagePopups };
          const destroying = new Set<OppSlotId>(s.destroying);
          const srcId = s.board[src] ?? undefined;
          const srcCard = srcId ? s.cardsById[srcId] : undefined;
          const eqId = s.board[linkedCSlot(src)];
          const eqCard = eqId ? s.cardsById[eqId] : undefined;
          const combat = combatHitAbilities(srcCard, eqCard);

          // Disruptive Precision: the strike hits the column's Weapon instead.
          if (s.weaponStrikes[src]) {
            if (!isHit(result.outcome)) return {};
            const oc = `OC${targetSlot[1]}` as OppCSlotId;
            const wId = s.opponentCBoard[oc];
            if (!wId || s.opponentCards[wId]?.subType !== 'Weapon') return {};
            return {
              opponentCBoard: { ...s.opponentCBoard, [oc]: null },
              opponentGraveyard: [...s.opponentGraveyard, wId],
              notice: makeNotice(`Disruptive Precision: ${s.opponentCards[wId]?.name} destroyed`),
            };
          }

          // On-hit riders shared by every damage path below.
          let extra: Partial<GameState> = {};
          const acc = newHitRiderAcc(s);
          const onHit = (hpDamage: number, killed: boolean) => {
            if (!srcId || !isHit(result.outcome)) return;
            applyHitRiders(s, acc, {
              attackerId: srcId,
              atkCard: srcCard,
              atkEq: eqCard,
              targetId: oppId,
              outcome: result.outcome,
              hpDamage,
              killed,
            });
            const before = s.opponentHand.length;
            extra = hitRiderPatch(s, acc, 'opponent');
            if (extra.opponentHand && extra.opponentHand.length < before) acc.notices.push(`${eqCard?.name}: opponent discards a card`);
            if (acc.notices.length) extra.notice = makeNotice(acc.notices[acc.notices.length - 1]);
          };

          // Bunker Busting Round (accepted): all bars break, no HP damage.
          if (bunkerBust && combat.breakAllArmorBars) {
            currentArmorBars[oppId] = 0;
            const usedActivatedAbilities = { ...s.usedActivatedAbilities };
            if (srcId) {
              const used = usedActivatedAbilities[srcId] ?? [];
              if (!used.includes(combat.breakAllArmorBars.name)) {
                usedActivatedAbilities[srcId] = [...used, combat.breakAllArmorBars.name];
              }
            }
            return { currentArmorBars, usedActivatedAbilities };
          }

          // Instant eliminations (Hidden Finisher, Headhunter; mandatory): send the
          // target straight to the graveyard, ignoring armor + Armor Bars.
          const cur = currentHp[oppId] ?? maxHp;
          const bars = currentArmorBars[oppId] ?? heroMaxBars(s, 'opponent', targetSlot);
          if (finisherEliminates(combat, defCard, { outcome: result.outcome, currentHp: cur, bars })) {
            currentHp[oppId] = 0;
            damagePopups[targetSlot] = (damagePopups[targetSlot] ?? 0) + cur;
            destroying.add(targetSlot);
            onHit(cur, true);
            return { ...extra, currentHp, damagePopups, destroying: [...destroying] };
          }

          // Normal armor math (armor auras + Equipment fold into flat armor).
          // Armor Piercing Rounds: ignore Armor Bars and Armor Value this turn.
          const pierce = !!srcId && taggedThisTurn(s, pierceTag(srcId));
          const armor = pierce ? 0 : heroArmor(s, 'opponent', targetSlot);
          const baseDmg = effectiveStats(s, src).dmg.value;
          // "Normal Hits ignore Armor Bars" (Anvil): resolve as if bar-less; bars stay intact.
          const skipBars = pierce || ignoresArmorBars(combat, result.outcome);
          const hitBars = skipBars ? 0 : bars;
          const hit = applyArmorToHit({ bars: hitBars, armor }, result.outcome, result.damage, baseDmg);
          const locked = s.armorLockTurn[oppId] === s.turn;
          if (!skipBars && !locked) currentArmorBars[oppId] = hit.bars;
          const barNote = armorBarNote(defCard?.name, hitBars, hit, locked, result.outcome);
          let hpDamage = Math.max(0, hit.hpDamage - unarmedReduction(s, 'opponent', targetSlot, src));
          // Deployable Cover soaks up to 40 of the incoming damage.
          hpDamage -= coverReduction(s, acc, 'opponent', oppId, hpDamage);
          let killed = false;
          if (hpDamage > 0) {
            const next = Math.max(0, cur - hpDamage);
            currentHp[oppId] = next;
            damagePopups[targetSlot] = (damagePopups[targetSlot] ?? 0) + hpDamage;
            if (next <= 0) {
              destroying.add(targetSlot);
              killed = true;
            }
          }
          onHit(hpDamage, killed);
          if (barNote && !extra.notice) extra.notice = makeNotice(barNote);
          return { ...extra, currentHp, currentArmorBars, damagePopups, destroying: [...destroying] };
        });
      };

      /** Round model: after Resolution, return to Battle while a Hero still has
       *  an attack left and something is targetable. */
      const playerHasAnotherRound = () => {
        const s = get();
        if (s.winner) return false;
        const ready = (['A1', 'A2', 'A3', 'A4'] as SlotId[]).some(
          (a) => s.board[a] && (s.attacksMade[s.board[a]!] ?? 0) > 0 && heroCanAttack(s, 'player', a),
        );
        return ready && legalTargets(s, 'opponent').length > 0;
      };

      /** Send every opponent Hero at 0 HP (with its linked C-card) to the
       *  opponent Graveyard and score it. Returns whether any fell. */
      const removeDeadOpponentHeroes = (): boolean => {
        let destroyedAny = false;
        let gained = 0;
        set((s) => {
          const opponentBoard = { ...s.opponentBoard };
          const opponentCBoard = { ...s.opponentCBoard };
          const opponentGraveyard = [...s.opponentGraveyard];
          const currentHp = { ...s.currentHp };
          const currentArmorBars = { ...s.currentArmorBars };
          for (const slot of OPP_SLOT_IDS) {
            const oppId = opponentBoard[slot];
            if (!oppId || (currentHp[oppId] ?? Infinity) > 0) continue;
            destroyedAny = true;
            gained += s.opponentCards[oppId]?.level ?? 0;
            opponentBoard[slot] = null;
            opponentGraveyard.push(oppId);
            delete currentHp[oppId];
            delete currentArmorBars[oppId];
            const ocSlot = `OC${slot[1]}` as OppCSlotId;
            const ocId = opponentCBoard[ocSlot];
            if (ocId) {
              opponentCBoard[ocSlot] = null;
              opponentGraveyard.push(ocId);
            }
          }
          return destroyedAny
            ? { destroying: [], opponentBoard, opponentCBoard, opponentGraveyard, currentHp, currentArmorBars }
            : { destroying: [] };
        });
        if (destroyedAny) awardPoints('player', gained);
        return destroyedAny;
      };

      /** Every attack has resolved: back to Battle for extra attacks, else End. */
      const finishPlayerResolution = () => {
        if (get().phase !== 'resolution') return;
        set({ activeAttacker: null, outcomePopups: {}, damagePopups: {}, resolutionRolls: {}, resolutionResults: {} });
        if (playerHasAnotherRound()) {
          set({ notice: makeNotice('Additional attacks available — Battle Phase') });
          goToPhase('battle');
        } else {
          goToPhase('end');
        }
      };

      /** Legal new targets for `src` after its declared target fell. */
      const playerRetargets = (s: GameState, src: SlotId): OppSlotId[] =>
        (legalTargets(s, 'opponent') as OppSlotId[]).filter((o) => targetLegality(s, src, o).ok);

      /**
       * Sequential Resolution (spec §7): attacks resolve ONE AT A TIME in the
       * order they were declared — roll, HIT/MISS, damage, then any Hero at 0 HP
       * is removed and scored immediately before the next attack starts. If an
       * attack's target already fell, Resolution pauses on `retargetPrompt` so
       * the player can pick a new legal target or stand down (the attack is
       * spent either way); with no legal target left it fizzles.
       */
      const runPlayerAttacks = (queue: SlotId[]): void => {
        const s = get();
        if (s.phase !== 'resolution' || s.winner) return;
        if (queue.length === 0) return finishPlayerResolution();
        const [src, ...rest] = queue;
        if (!s.board[src] || !(src in s.attackTargets)) return runPlayerAttacks(rest);
        const tgt = s.attackTargets[src] as OppSlotId | null | undefined;
        if (!tgt || !s.opponentBoard[tgt]) {
          const name = s.cardsById[s.board[src]!]?.name ?? 'Attacker';
          if (s.weaponStrikes[src] || playerRetargets(s, src).length === 0) {
            set({ notice: makeNotice(`${name}'s attack fizzles — no target`) });
            return runPlayerAttacks(rest);
          }
          set({
            activeAttacker: src,
            retargetPrompt: { sourceSlot: src },
            pendingCombatQueue: rest,
            targeting: src,
            aimPoint: null,
            notice: makeNotice(`${name}'s target fell — choose a new target or stand down`),
          });
          return;
        }
        strikePlayerAttack(src, rest);
      };

      /**
       * Strike with ONE attacker, using the d20 it already threw in the
       * Resolution volley (every die is rolled together up front; attacks then
       * play out one at a time). The die stays in the tray; the attacker is
       * marked active and its HIT/MISS pops as the strike lands.
       */
      const strikePlayerAttack = (src: SlotId, rest: SlotId[]) => {
        const s0 = get();
        const value = s0.resolutionRolls[src]?.value ?? 1 + Math.floor(Math.random() * DICE_SIDES);
        set((s) => {
          const eff = effectiveStats(s, src);
          const attackerId = s.board[src];
          const special = isSpecialHero(attackerId ? s.cardsById[attackerId] : undefined);
          const penalty = attackerId ? echoLeadPenalty(s, 'player', src, s.attacksMade[attackerId] ?? 0) : 0;
          const tgt = s.attackTargets[src];
          const tgtId = tgt ? s.opponentBoard[tgt] : null;
          const holo = tgtId ? holoMarkAcc(s, 'player', tgtId) : 0;
          const result = resolveRoll(value, eff.dmg.value, eff.acc.value + penalty + holo, special, eff.missDmg.value);
          return {
            activeAttacker: src,
            damagePopups: {},
            resolutionRolls: { ...s.resolutionRolls, [src]: { value, rolling: false } },
            resolutionResults: { [src]: result },
            outcomePopups: { [src]: result },
            lastRolls: { ...s.lastRolls, [src]: value },
          };
        });
        landPlayerAttack(src, rest);
      };

      /**
       * Land the settled strike. Snow Viper's Bunker Busting Round (available,
       * target still barred, no instant finisher) PAUSES on `combatPrompt`;
       * `resolveCombatPrompt` resumes via `afterPlayerAttack`.
       */
      const landPlayerAttack = (src: SlotId, rest: SlotId[]) => {
        const s = get();
        const result = s.resolutionResults[src];
        const targetSlot = s.attackTargets[src] as OppSlotId | null | undefined;
        const oppId = targetSlot ? s.opponentBoard[targetSlot] : null;
        if (result && isHit(result.outcome) && targetSlot && oppId && !s.weaponStrikes[src]) {
          const srcId = s.board[src] ?? undefined;
          const srcCard = srcId ? s.cardsById[srcId] : undefined;
          const eqId = s.board[linkedCSlot(src)];
          const combat = combatHitAbilities(srcCard, eqId ? s.cardsById[eqId] : undefined);
          const cur = s.currentHp[oppId] ?? opponentEffectiveStats(s, targetSlot).hp.value;
          const bars = heroBars(s, 'opponent', targetSlot);
          // An instant elimination takes precedence: if it fires, no bunker prompt.
          const finisher = finisherEliminates(combat, s.opponentCards[oppId], { outcome: result.outcome, currentHp: cur, bars });
          if (!finisher && combat.breakAllArmorBars && srcId && bars >= 1) {
            const used = s.usedActivatedAbilities[srcId] ?? [];
            if (!used.includes(combat.breakAllArmorBars.name)) {
              set({
                combatPrompt: {
                  sourceSlot: src,
                  targetSlot,
                  sourceCardId: srcId,
                  targetCardId: oppId,
                  abilityName: combat.breakAllArmorBars.name,
                },
                pendingCombatQueue: rest,
              });
              return;
            }
          }
        }
        applyCombatHit(src, false);
        afterPlayerAttack(rest);
      };

      /** Dwell on this attack's pop-ups, remove + score any fallen Hero, then
       *  move on to the next attack. */
      const afterPlayerAttack = (rest: SlotId[]) => {
        setTimeout(() => {
          if (get().phase !== 'resolution') return;
          const fell = removeDeadOpponentHeroes();
          set({ outcomePopups: {}, damagePopups: {} });
          setTimeout(() => runPlayerAttacks(rest), (fell ? GRAVEYARD_TRAVEL_MS : 0) + ATTACK_GAP_MS);
        }, OUTCOME_POPUP_MS);
      };

      /**
       * Resolution-phase entry: spend each declared attack (bookkeeping), wait
       * for the banner to clear, then resolve the attacks one by one in
       * declaration order (`attackTargets` insertion order).
       */
      const beginResolution = () => {
        set({ outcomePopups: {}, resolutionRolls: {}, resolutionResults: {}, damagePopups: {}, activeAttacker: null });
        const sources = Object.keys(get().attackTargets) as SlotId[];
        set((s) => {
          const attacksMade = { ...s.attacksMade };
          const usedActivatedAbilities = { ...s.usedActivatedAbilities };
          const bonusAttacks = { ...s.bonusAttacks };
          const pinnedTargets = { ...s.pinnedTargets };
          for (const src of sources) {
            const id = s.board[src];
            if (!id) continue;
            attacksMade[id] = (attacksMade[id] ?? 0) + 1;
            if (s.weaponStrikes[src]) {
              usedActivatedAbilities[id] = [...(usedActivatedAbilities[id] ?? []), 'Disruptive Precision'];
            }
            // Moonrise Ambush: each Daybreak attack grants Midnight a pinned attack.
            const target = s.attackTargets[src];
            const targetId = target ? s.opponentBoard[target as OppSlotId] : null;
            if (targetId) moonriseGrant(s, 'player', id, targetId, { bonusAttacks, pinnedTargets });
          }
          return { attacksMade, usedActivatedAbilities, bonusAttacks, pinnedTargets };
        });
        if (sources.length === 0) {
          setTimeout(() => {
            if (get().phase === 'resolution') goToPhase('end');
          }, RESOLUTION_ROLL_DELAY_MS + 300);
          return;
        }
        setTimeout(() => {
          if (get().phase !== 'resolution') return;
          rollVolley('player', sources, () => runPlayerAttacks(sources));
        }, RESOLUTION_ROLL_DELAY_MS);
      };

      /**
       * Throw every attacker's d20 into the tray at once, settle them together,
       * then hand off to the one-at-a-time strike sequence. Values are chosen
       * here and read back by each strike.
       */
      const rollVolley = <S extends SlotId | OppSlotId>(side: 'player' | 'opponent', sources: S[], then: () => void) => {
        const key = side === 'player' ? 'resolutionRolls' : 'oppResolutionRolls';
        const values = Object.fromEntries(sources.map((src) => [src, 1 + Math.floor(Math.random() * DICE_SIDES)])) as Record<string, number>;
        const dice = (rolling: boolean) =>
          Object.fromEntries(sources.map((src) => [src, { value: values[src], rolling }])) as Record<string, DiceState>;
        const live = () => (side === 'player' ? get().phase === 'resolution' : oppActive());
        // Physics dice report how long they tumble; strike only once all have settled.
        const settleMs = planVolley(side, values) ?? DICE_ROLL_MS;
        set((s) => ({ [key]: dice(true), lastRolls: { ...s.lastRolls, ...values } }) as Partial<GameState>);
        setTimeout(() => {
          if (!live()) return;
          set({ [key]: dice(false) } as Partial<GameState>);
        }, settleMs);
        setTimeout(() => {
          if (live()) then();
        }, settleMs + DICE_HOLD_MS);
      };

      /**
       * Enter `next` phase: bump the announce counter (re-plays the banner), set
       * the phase (optionally incrementing the turn), and run that phase's entry
       * effects. Draw draws then auto-advances to Main; Resolution rolls the
       * declared attackers' dice then auto-advances to End; End runs its cleanup
       * and clears the attacker selection / spent dice.
       */
      const goToPhase = (next: Phase, incTurn = false) => {
        if (get().winner) return;
        set((s) => ({
          phase: next,
          turn: incTurn ? s.turn + 1 : s.turn,
          phaseAnnounce: s.phaseAnnounce + 1,
          // Any mid-resolution ability selection is abandoned on a phase change.
          abilityTargeting: null,
          abilityPrompt: null,
          combatPrompt: null,
          pendingCombatQueue: null,
          retargetPrompt: null,
          activeAttacker: null,
          // Leaving Resolution for End consumes the attack declaration. The dice
          // + results linger with the outcome pop-up and clear together after it.
          ...(next === 'end' || next === 'battle'
            ? { attackTargets: {}, weaponStrikes: {}, targeting: null, aimPoint: null }
            : {}),
        }));
        if (next === 'draw') {
          const handSize = get().hand.length;
          const count = handSize < HAND_TARGET ? HAND_TARGET - handSize : 1;
          drawStaggered(count);
          setTimeout(() => {
            if (get().phase === 'draw') goToPhase('main');
          }, DRAW_PHASE_DWELL_MS + count * MULTI_DRAW_STAGGER_MS);
        } else if (next === 'resolution') {
          beginResolution();
        } else if (next === 'end') {
          runEndPhase();
          // End auto-advances (Phase 7): after a dwell, hand the turn to the
          // other player. Only the player's End routes through here; the
          // opponent's End is handled inside runOpponentTurn.
          afterFx(END_PHASE_DWELL_MS, () => {
            if (get().phase === 'end' && get().activePlayer === 'player' && !get().counterPrompt) runOpponentTurn();
          });
        }
      };

      /**
       * Opponent target selection (Phase 7 Slice 3). Each occupied opponent
       * Vanguard picks a player A-card to strike: the card in its own column if
       * present, otherwise a random occupied player A-slot. With no player
       * A-cards on the field the opponent makes no attacks. Stored in
       * `oppAttackTargets` (mirror of the player's `attackTargets`).
       */
      /** CPU strength; tests that never pick one get the classic Easy AI. */
      const cpuDifficulty = (): Difficulty => get().difficulty ?? 'easy';

      const declareOpponentAttacks = () =>
        set((s) => {
          // Stealth (Whiteout, Whisper) and forced targets (Iron Wall, Polar
          // Presence) narrow the legal pool.
          const legal = new Set(legalTargets(s, 'player'));
          const targets = (['A1', 'A2', 'A3', 'A4'] as SlotId[]).flatMap((a) => {
            const id = s.board[a];
            if (!id || !legal.has(a)) return [];
            const hp = s.currentHp[id] ?? effectiveStats(s, a).hp.value;
            const bars = s.currentArmorBars[id] ?? heroMaxBars(s, 'player', a);
            return [{ slot: a, hp, bars, level: s.cardsById[id]?.level ?? 1 }];
          });
          const attackers = OPP_SLOT_IDS.flatMap((o) =>
            s.opponentBoard[o] && heroCanAttack(s, 'opponent', o)
              ? (() => {
                  const eff = opponentEffectiveStats(s, o);
                  const id = s.opponentBoard[o]!;
                  return [
                    {
                      slot: o,
                      dmg: eff.dmg.value,
                      missDmg: eff.missDmg.value,
                      acc: eff.acc.value,
                      special: isSpecialHero(s.opponentCards[id]),
                      damageBonus: damageCounterBonus(s, 'opponent', id),
                    },
                  ];
                })()
              : [],
          );
          const plan = planAttacks({ attackers, targets, forced: null, difficulty: cpuDifficulty() });
          const oppWeaponStrikes: GameState['oppWeaponStrikes'] = {};
          for (const a of attackers) {
            const id = s.opponentBoard[a.slot]!;
            // Moonrise Ambush: the bonus attack goes at Daybreak's target.
            const pinned = pinnedTarget(s, id);
            const pinSlot = pinned ? targets.find((t) => s.board[t.slot] === pinned)?.slot : undefined;
            if (pinSlot) plan[a.slot] = pinSlot;
            // High-Ground Deployment: an unarmed attacker retargets or stands down.
            if (plan[a.slot] && !highGroundAllows(s, 'player', plan[a.slot]!, a.slot)) {
              const alt = targets
                .filter((t) => highGroundAllows(s, 'player', t.slot, a.slot))
                .sort((x, y) => x.hp - y.hp)[0];
              if (alt) plan[a.slot] = alt.slot;
              else delete plan[a.slot];
            }
            const target = plan[a.slot];
            const tgt = target ? targets.find((t) => t.slot === target) : undefined;
            if (target && tgt && cpuPrefersWeaponStrike(s, a.slot, target, a.dmg, tgt.hp, cpuDifficulty())) {
              oppWeaponStrikes[a.slot] = true;
            }
          }
          // Attack ORDER is tactical (spec §7): attacks resolve one at a time, so
          // the weakest hitters go first to strip Armor Bars and soften targets,
          // and the biggest hitter swings last to finish (or retarget if its
          // target already fell). Easy keeps the planner's order.
          const ordered: GameState['oppAttackTargets'] = {};
          const order = Object.keys(plan) as OppSlotId[];
          if (cpuDifficulty() !== 'easy') {
            const dmgOf = (o: OppSlotId) => attackers.find((a) => a.slot === o)?.dmg ?? 0;
            order.sort((x, y) => dmgOf(x) - dmgOf(y));
          }
          for (const o of order) ordered[o] = plan[o];
          return { oppAttackTargets: ordered, oppWeaponStrikes };
        });

      /** CPU round model: another Battle round while a Hero has attacks left. */
      const oppHasAnotherRound = () => {
        const s = get();
        if (s.winner) return false;
        const ready = OPP_SLOT_IDS.some((o) => {
          const id = s.opponentBoard[o];
          return id && (s.attacksMade[id] ?? 0) > 0 && heroCanAttack(s, 'opponent', o);
        });
        return ready && legalTargets(s, 'player').length > 0;
      };

      /** Declare the CPU's attacks and run Resolution (one round). */
      const runOppAttackRound = () => {
        declareOpponentAttacks();
        setTimeout(() => {
          if (!oppActive()) return;
          set((s) => ({ phase: 'resolution', phaseAnnounce: s.phaseAnnounce + 1 }));
          beginOpponentResolution();
        }, OPP_PHASE_STEP_MS);
      };

      /** After a CPU Resolution settles: loop for extra attacks, else End. */
      const afterOppResolution = () => {
        if (!oppActive() || get().winner) return;
        if (oppHasAnotherRound()) {
          set((s) => ({ phase: 'battle', phaseAnnounce: s.phaseAnnounce + 1, oppAttackTargets: {} }));
          setTimeout(() => oppActive() && runOppAttackRound(), OPP_PHASE_STEP_MS);
        } else {
          finishOpponentTurn();
        }
      };

      /** True while the opponent's auto-turn is the active turn. */
      const oppActive = () => get().activePlayer === 'opponent';

      /** Show the opponent's End banner, then hand the turn back to the player. */
      const finishOpponentTurn = () => {
        if (!oppActive() || get().winner) return;
        {
          const cont = continuousEndOfTurn(get(), 'opponent');
          if (cont.notices.length) set({ ...cont.patch, notice: makeNotice(`CPU ${cont.notices.join(' · ')}`) });
        }
        // Scavenge The Dead: draw 1 per player Hero downed this CPU turn, max 2.
        const sc = scavengeDraws(get(), 'opponent');
        if (sc) {
          set({ notice: makeNotice(`Scavenge The Dead — CPU draws ${sc.n}`) });
          for (let i = 0; i < sc.n; i++) drawOpponentCard();
        }
        // "At the end of your turn, place 1 counter on this Hero" (CPU side).
        set((s) => {
          const counters = { ...s.counters };
          let any = false;
          for (const o of OPP_SLOT_IDS) {
            const id = s.opponentBoard[o];
            const ca = id ? counterAbility(s.opponentCards[id]) : null;
            if (!id || !ca || ca.effect.gain !== 'endOfTurn') continue;
            counters[id] = (counters[id] ?? 0) + 1;
            any = true;
          }
          return any ? { counters } : {};
        });
        // Opponent Heroes whose counters hit the threshold transform now; an
        // optional payoff (Devil Dog Reinforcement) only when it's an upgrade.
        const st = get();
        for (const o of OPP_SLOT_IDS) {
          const id = st.opponentBoard[o];
          const ca = id ? counterAbility(st.opponentCards[id]) : null;
          if (!id || !ca || (st.counters[id] ?? 0) < ca.effect.threshold) continue;
          if (ca.ir.optional && (cpuDifficulty() === 'easy' || !counterCashIn(get(), 'opponent', id))) continue;
          counterTransform('opponent', id);
        }
        // Mirror of the player's End cleanup: non-continuous Ability cards go to the GY.
        sweepEndAbilityCards('opponent');
        set((s) => {
          return {
            phase: 'end',
            phaseAnnounce: s.phaseAnnounce + 1,
            oppAttackTargets: {},
            // Mirror of the player's End: the Replen pile shuffles back into the
            // Deck (with a visible riffle) — only when there's something to shuffle.
            ...(s.opponentReplen.length
              ? { opponentDeck: [...s.opponentDeck, ...s.opponentReplen], opponentReplen: [], opponentDeckSpread: true }
              : {}),
          };
        });
        if (get().opponentDeckSpread) {
          setTimeout(
            () => set((s) => ({ opponentDeck: shuffleArray(s.opponentDeck), opponentDeckSpread: false })),
            SHUFFLE_SPREAD_MS,
          );
        }
        scoreEmptyField('opponent');
        afterFx(END_PHASE_DWELL_MS, () => {
          if (!oppActive() || get().winner) return;
          // "During your opponent's next turn" effects (Heavy Suppression, Iron
          // Wall) expire as that turn ends.
          set((s) => ({
            turn: s.turn + 1,
            activePlayer: 'player',
            usedActivatedAbilities: {},
            // Debuffs on CPU Heroes expire; the CPU's own on player Heroes last
            // through the player's turn.
            enemyStatDebuffs: Object.fromEntries(
              Object.entries(s.enemyStatDebuffs).filter(([id]) => !s.opponentCards[id]),
            ),
            forcedTarget: null,
            attacksMade: {},
            bonusAttacks: {},
            weaponStrikes: {},
            oppWeaponStrikes: {},
            oppTurnStatBuffs: {},
            pinnedTargets: {},
            abilityCardsPlayed: 0,
            enemyDownThisTurn: 0,
          }));
          goToPhase('draw');
        });
      };

      /**
       * The opponent's Resolution (Phase 7 Slice 3): a mirror of the player's
       * `beginResolution`. Every declared opponent attacker rolls a D20 over its
       * own card, the roll resolves against the opponent's effective DMG/ACC, and
       * the damage lands on the targeted player A-cards — draining their HP bars
       * and sending any that hit 0 to the PLAYER's graveyard. When the dice and
       * pop-ups clear, control returns to the player.
       */
      const beginOpponentResolution = () => {
        set({ oppOutcomePopups: {}, oppResolutionRolls: {}, oppResolutionResults: {}, oppDamagePopups: {}, activeAttacker: null });
        const sources = Object.keys(get().oppAttackTargets) as OppSlotId[];
        if (sources.length === 0) {
          setTimeout(() => finishOpponentTurn(), RESOLUTION_ROLL_DELAY_MS + 300);
          return;
        }
        set((s) => {
          const attacksMade = { ...s.attacksMade };
          const bonusAttacks = { ...s.bonusAttacks };
          const pinnedTargets = { ...s.pinnedTargets };
          const usedActivatedAbilities = { ...s.usedActivatedAbilities };
          for (const src of sources) {
            const id = s.opponentBoard[src];
            if (!id) continue;
            attacksMade[id] = (attacksMade[id] ?? 0) + 1;
            if (s.oppWeaponStrikes[src]) {
              usedActivatedAbilities[id] = [...(usedActivatedAbilities[id] ?? []), 'Disruptive Precision'];
            }
            // Moonrise Ambush: each Daybreak attack grants Midnight a pinned attack.
            const target = s.oppAttackTargets[src];
            const targetId = target ? s.board[target] : null;
            if (targetId) moonriseGrant(s, 'opponent', id, targetId, { bonusAttacks, pinnedTargets });
          }
          return { attacksMade, bonusAttacks, pinnedTargets, usedActivatedAbilities };
        });
        setTimeout(() => {
          if (oppActive()) rollVolley('opponent', sources, () => runOppAttacks(sources));
        }, RESOLUTION_ROLL_DELAY_MS);
      };

      /** CPU retarget after its declared target fell: the lowest-HP legal
       *  player Hero this attacker may strike, or null (the attack fizzles). */
      const cpuRetarget = (s: GameState, src: OppSlotId): SlotId | null => {
        const options = (legalTargets(s, 'player') as SlotId[]).filter(
          (t) => s.board[t] && highGroundAllows(s, 'player', t, src),
        );
        const hp = (t: SlotId) => s.currentHp[s.board[t]!] ?? effectiveStats(s, t).hp.value;
        return options.sort((x, y) => hp(x) - hp(y))[0] ?? null;
      };

      /** CPU mirror of `runPlayerAttacks`: one attack at a time, immediate
       *  removal + scoring, automatic retarget when a target already fell. */
      const runOppAttacks = (queue: OppSlotId[]): void => {
        const s = get();
        if (!oppActive() || s.winner) return;
        if (queue.length === 0) {
          set({ activeAttacker: null, oppOutcomePopups: {}, oppDamagePopups: {}, oppResolutionRolls: {}, oppResolutionResults: {} });
          afterOppResolution();
          return;
        }
        const [src, ...rest] = queue;
        if (!s.opponentBoard[src] || !(src in s.oppAttackTargets)) return runOppAttacks(rest);
        const tgt = s.oppAttackTargets[src];
        if (!tgt || !s.board[tgt]) {
          const name = s.opponentCards[s.opponentBoard[src]!]?.name ?? 'Attacker';
          const alt = s.oppWeaponStrikes[src] ? null : cpuRetarget(s, src);
          if (!alt) {
            set({ notice: makeNotice(`CPU ${name}'s attack fizzles — no target`) });
            return runOppAttacks(rest);
          }
          set({
            activeAttacker: src,
            oppAttackTargets: { ...s.oppAttackTargets, [src]: alt },
            notice: makeNotice(`CPU ${name} retargets ${s.cardsById[s.board[alt]!]?.name ?? 'a Hero'}`),
          });
          setTimeout(() => oppActive() && strikeOppAttack(src, rest), RETARGET_PAUSE_MS);
          return;
        }
        strikeOppAttack(src, rest);
      };

      /** CPU mirror of `strikePlayerAttack`: strike with the die it already
       *  threw in the volley, then dwell on the pop-ups and continue. */
      const strikeOppAttack = (src: OppSlotId, rest: OppSlotId[]) => {
        const value = get().oppResolutionRolls[src]?.value ?? 1 + Math.floor(Math.random() * DICE_SIDES);
        set((s) => {
          const eff = opponentEffectiveStats(s, src);
          const attackerId = s.opponentBoard[src];
          const special = isSpecialHero(attackerId ? s.opponentCards[attackerId] : undefined);
          const tgt = s.oppAttackTargets[src];
          const tgtId = tgt ? s.board[tgt] : null;
          const holo = tgtId ? holoMarkAcc(s, 'opponent', tgtId) : 0;
          const result = resolveRoll(value, eff.dmg.value, eff.acc.value + holo, special, eff.missDmg.value);
          return {
            activeAttacker: src,
            oppOutcomePopups: {},
            oppDamagePopups: {},
            oppResolutionRolls: { ...s.oppResolutionRolls, [src]: { value, rolling: false } },
            oppResolutionResults: { [src]: result },
            lastRolls: { ...s.lastRolls, [src]: value },
          };
        });
        applyOppHit(src);
        setTimeout(() => {
          if (!oppActive()) return;
          const fell = removeDeadPlayerHeroes();
          set({ oppOutcomePopups: {}, oppDamagePopups: {} });
          setTimeout(() => runOppAttacks(rest), (fell ? GRAVEYARD_TRAVEL_MS : 0) + ATTACK_GAP_MS);
        }, OUTCOME_POPUP_MS);
      };

      /** Land one settled CPU strike: armor math, finishers, riders. */
      const applyOppHit = (src: OppSlotId) =>
        set((s) => {
          const popups: Record<string, RollResult> = { ...s.oppResolutionResults };
          const currentHp = { ...s.currentHp };
          const currentArmorBars = { ...s.currentArmorBars };
          const oppDamagePopups: Partial<Record<SlotId, number>> = {};
          const destroyingSet = new Set<SlotId>();
          const counters = { ...s.counters };
          const acc = newHitRiderAcc(s);
          const barNotes: string[] = [];
          let board = s.board;
          let graveyard = s.graveyard;
          const strike = () => {
            const result = s.oppResolutionResults[src];
            if (!result || result.outcome === 'fumble') return;
            const target = s.oppAttackTargets[src] as SlotId | null;
            if (!target) return;
            const pid = s.board[target];
            if (!pid) return;
            const attackerId = s.opponentBoard[src];
            const atkCard = attackerId ? s.opponentCards[attackerId] : undefined;
            const atkEqId = s.opponentCBoard[`OC${src[1]}` as OppCSlotId];
            const atkEq = atkEqId ? s.opponentCards[atkEqId] : undefined;
            const combat = combatHitAbilities(atkCard, atkEq);
            const maxHp = effectiveStats(s, target).hp.value;
            const pierce = !!attackerId && taggedThisTurn(s, pierceTag(attackerId));
            const armor = pierce ? 0 : heroArmor(s, 'player', target);
            const bars = currentArmorBars[pid] ?? heroMaxBars(s, 'player', target);
            const baseDmg = opponentEffectiveStats(s, src).dmg.value;
            const curHp = currentHp[pid] ?? maxHp;
            const landed = result.outcome;
            const rider = (hpDamage: number, killed: boolean) =>
              attackerId &&
              isHit(landed) &&
              applyHitRiders(s, acc, { attackerId, atkCard, atkEq, targetId: pid, outcome: landed, hpDamage, killed });
            // Disruptive Precision: the strike destroys the column's Weapon instead.
            if (s.oppWeaponStrikes[src]) {
              if (!isHit(result.outcome)) return;
              const cSlot = `C${target[1]}` as SlotId;
              const wId = board[cSlot];
              if (wId && s.cardsById[wId]?.subType === 'Weapon') {
                board = { ...board, [cSlot]: null };
                graveyard = [...graveyard, wId];
                acc.notices.push(`Disruptive Precision: ${s.cardsById[wId]?.name} destroyed`);
              }
              return;
            }
            // Headhunter-style finishers eliminate outright.
            if (finisherEliminates(combat, s.cardsById[pid], { outcome: result.outcome, currentHp: curHp, bars })) {
              if (curHp > 0) {
                currentHp[pid] = 0;
                oppDamagePopups[target] = (oppDamagePopups[target] ?? 0) + curHp;
                destroyingSet.add(target);
                rider(curHp, true);
              } else rider(0, false);
              return;
            }
            const skipBars = pierce || ignoresArmorBars(combat, result.outcome);
            const hit = applyArmorToHit({ bars: skipBars ? 0 : bars, armor }, result.outcome, result.damage, baseDmg);
            // Shell Up: bars still absorb the hit but aren't reduced.
            const locked = s.armorLockTurn[pid] === s.turn;
            if (!skipBars && !locked) currentArmorBars[pid] = hit.bars;
            const barNote = armorBarNote(s.cardsById[pid]?.name, skipBars ? 0 : bars, hit, locked, result.outcome);
            if (barNote) barNotes.push(barNote);
            let hpDamage = Math.max(0, hit.hpDamage - unarmedReduction(s, 'player', target, src));
            hpDamage -= coverReduction(s, acc, 'player', pid, hpDamage);
            let killed = false;
            if (hpDamage > 0) {
              const next = Math.max(0, curHp - hpDamage);
              currentHp[pid] = next;
              oppDamagePopups[target] = (oppDamagePopups[target] ?? 0) + hpDamage;
              if (next <= 0) {
                destroyingSet.add(target);
                killed = true;
              }
              // "Each time this Hero inflicts damage on an enemy Hero" counters.
              const ca = attackerId ? counterAbility(s.opponentCards[attackerId]) : null;
              if (attackerId && ca?.effect.gain === 'inflictDamage') counters[attackerId] = (counters[attackerId] ?? 0) + 1;
            }
            rider(hpDamage, killed);
          };
          strike();
          const riders = hitRiderPatch({ ...s, board, graveyard }, acc, 'player');
          return {
            board,
            graveyard,
            ...riders,
            ...(acc.notices.length
              ? { notice: makeNotice(acc.notices[acc.notices.length - 1]) }
              : barNotes.length
                ? { notice: makeNotice(barNotes.join(' · ')) }
                : {}),
            counters,
            oppOutcomePopups: popups,
            oppDamagePopups,
            currentHp,
            currentArmorBars,
            oppDestroying: [...destroyingSet],
          };
        });

      /** Send every player Hero at 0 HP (with its linked C-card) to the
       *  player's Graveyard and score it for the CPU. Returns whether any fell. */
      const removeDeadPlayerHeroes = (): boolean => {
        let destroyedAny = false;
        let gained = 0;
        set((s) => {
          const board = { ...s.board };
          const graveyard = [...s.graveyard];
          const currentHp = { ...s.currentHp };
          const currentArmorBars = { ...s.currentArmorBars };
          const activatedStatBuffs = { ...s.activatedStatBuffs };
          const usedActivatedAbilities = { ...s.usedActivatedAbilities };
          const playerHeroLosses = [...s.playerHeroLosses];
          for (const slot of ['A1', 'A2', 'A3', 'A4'] as SlotId[]) {
            const pid = board[slot];
            if (!pid || (currentHp[pid] ?? Infinity) > 0) continue;
            destroyedAny = true;
            gained += s.cardsById[pid]?.level ?? 0;
            board[slot] = null;
            graveyard.push(pid);
            playerHeroLosses.push({ cardId: pid, turn: s.turn });
            delete currentHp[pid];
            delete currentArmorBars[pid];
            delete activatedStatBuffs[pid];
            delete usedActivatedAbilities[pid];
            // The linked C-card (same column support) falls with its A-card.
            const cSlot = `C${slot[1]}` as SlotId;
            const cid = board[cSlot];
            if (cid) {
              board[cSlot] = null;
              graveyard.push(cid);
            }
          }
          return destroyedAny
            ? {
                oppDestroying: [],
                board,
                graveyard,
                currentHp,
                currentArmorBars,
                activatedStatBuffs,
                usedActivatedAbilities,
                playerHeroLosses,
              }
            : { oppDestroying: [] };
        });
        if (destroyedAny) awardPoints('opponent', gained);
        return destroyedAny;
      };

      /**
       * Opponent draw step (Phase 7 Slice 4): move the top card of the
       * opponent's own deck into its hand. No-op on an empty deck. The hidden
       * hand is rendered as face-down backs, so this just grows the fan.
       */
      const drawOpponentCard = () =>
        set((s) => {
          if (s.opponentDeck.length === 0) return {} as Partial<GameState>;
          const deck = [...s.opponentDeck];
          const top = deck.pop()!;
          return { opponentDeck: deck, opponentHand: [...s.opponentHand, top] };
        });

      /**
       * Opponent draw phase: draw under the same rule as the player — refill the
       * hand up to HAND_TARGET, or a single card if already at/above it — with the
       * same stagger so the backs pop off the deck one at a time (Slice 4b).
       */
      const drawOpponentCards = () => {
        const handSize = get().opponentHand.length;
        const count = handSize < HAND_TARGET ? HAND_TARGET - handSize : 1;
        drawOpponentCard();
        for (let i = 1; i < count; i++) {
          setTimeout(() => {
            if (oppActive()) drawOpponentCard();
          }, i * MULTI_DRAW_STAGGER_MS);
        }
      };

      /**
       * Opening, once the deck and difficulty are picked: both Decks riffle a
       * few times, both sides draw their opening hand together, then the
       * Keep/Mulligan prompt opens. Timers die with `reset` (epoch bump).
       */
      const startOpening = () => {
        const epoch = openingEpoch;
        const at = (ms: number, fn: () => void) =>
          globalThis.setTimeout(() => {
            if (epoch === openingEpoch) fn();
          }, ms);
        const round = SHUFFLE_SPREAD_MS + OPENING_SHUFFLE_GAP_MS;
        for (let k = 0; k < OPENING_SHUFFLES; k++) {
          at(k * round, () => set({ deckSpread: true, opponentDeckSpread: true }));
          at(k * round + SHUFFLE_SPREAD_MS, () =>
            set((s) => ({
              deck: shuffleArray(s.deck),
              opponentDeck: shuffleArray(s.opponentDeck),
              deckSpread: false,
              opponentDeckSpread: false,
            })),
          );
        }
        const dealAt = OPENING_SHUFFLES * round + OPENING_SHUFFLE_GAP_MS;
        for (let i = 0; i < OPENING_HAND_SIZE; i++) {
          at(dealAt + i * OPENING_DEAL_STAGGER_MS, () => {
            const s = get();
            if (s.hand.length < OPENING_HAND_SIZE && s.deck.length > 0) s.drawCard();
            if (get().opponentHand.length < OPENING_HAND_SIZE) drawOpponentCard();
          });
        }
        at(dealAt + OPENING_HAND_SIZE * OPENING_DEAL_STAGGER_MS + 450, () => get().offerMulligan());
      };

      /** Flip for the first turn, show the result, then start that side's turn 1. */
      const startCoinFlip = () => {
        if (get().coinFlip || get().phaseAnnounce !== 0) return;
        const epoch = openingEpoch;
        const winner = Math.random() < 0.5 ? 'player' : 'opponent';
        set({ coinFlip: { winner, landed: false } });
        globalThis.setTimeout(() => {
          if (epoch === openingEpoch && get().coinFlip) set({ coinFlip: { winner, landed: true } });
        }, COIN_FLIP_SPIN_MS);
        globalThis.setTimeout(() => {
          if (epoch !== openingEpoch || !get().coinFlip) return;
          set({ coinFlip: null });
          if (winner === 'player') {
            goToPhase('draw');
          } else {
            // runOpponentTurn advances the turn, so the CPU's first turn is turn 1.
            set({ turn: 0 });
            runOpponentTurn();
          }
        }, COIN_FLIP_SPIN_MS + COIN_FLIP_RESULT_MS);
      };

      /**
       * Reveal-and-clear a just-played opponent card: it's showcased face-up
       * center-screen (its reveal) then springs to its slot.
       */
      const revealOppCard = (cardId: CardId) =>
        setTimeout(() => {
          set((st) => (st.oppSummon && st.oppSummon.cardId === cardId ? { ...st, oppSummon: null } : st));
        }, OPP_PLAY_SHOWCASE_MS);

      // ---- CPU deck/hand/field primitives (mirrors of the player's) ----------

      const oppSendFromHand = (id: CardId, to: 'graveyard' | 'replen') =>
        set((s) => ({
          opponentHand: s.opponentHand.filter((x) => x !== id),
          ...(to === 'graveyard'
            ? { opponentGraveyard: [...s.opponentGraveyard, id] }
            : { opponentReplen: [...s.opponentReplen, id] }),
        }));

      /** One visible step of a CPU spell; returning false fizzles the rest. */
      type OppFx = () => boolean | void;

      /**
       * Decide whether the CPU can (and on Normal/Hard, should) cast B-card
       * `cardId` in this window. Returns the effect steps to run once the card's
       * reveal lands, or null. Main-timed (and Cont.) cards cast in Main,
       * Battle-timed ones in Battle before attacks are declared. Every spell
       * resolves through the shared engine (`src/cards/spellEngine.ts`), the same
       * code the player's casts use, with the CPU making each pick.
       */
      const planOppSpell = (cardId: CardId, window: 'main' | 'battle'): OppFx[] | null => {
        const s = get();
        const card = s.opponentCards[cardId];
        if (!card || card.type !== 'B') return null;
        if (playWindow(card) !== window) return null;
        const ir = parseSpell(card.effect);
        if (!ir) {
          // Continuous cards act on their own once face-up.
          return isKnownContinuous(card) && !abilityCardUnusable(s, card, 'opponent') ? [] : null;
        }
        // Never waste a card that would do nothing (any difficulty).
        if (abilityCardUnusable(s, card, 'opponent')) return null;
        const d = cpuDifficulty();
        if (!cpuSpellWorthIt(s, 'opponent', ir, cardId, d)) return null;
        let costPick: CardId | null = null;
        if (ir.cost) {
          costPick = cheapestHandCard(s, cardId, ir.cost.to, (c) => !ir.cost!.heroOnly || c.type === 'A');
          if (!costPick) return null;
        }
        const pay: OppFx[] = costPick
          ? [() => {
              if (!get().opponentHand.includes(costPick!)) return false;
              oppSendFromHand(costPick!, ir.cost!.to);
            }]
          : [];
        let memo: SpellMemo = {};
        const steps = ir.steps.map((step): OppFx => () => {
          const deckBefore = get().opponentDeck;
          let r = beginStep(get(), 'opponent', step, memo);
          const isReveal = step.kind === 'reveal' || step.kind === 'revealHeroes';
          const revealed = isReveal
            ? r.choice?.revealed ?? deckBefore.filter((id) => !(r.patch.opponentDeck ?? deckBefore).includes(id))
            : [];
          const picked: CardId[] = [];
          for (;;) {
            memo = r.memo;
            set({ ...r.patch, ...(r.log ? { notice: makeNotice(`${card.name} ${r.log}`) } : {}) });
            if (r.fizzle) break;
            if (!r.choice) break;
            const pick = cpuSpellPick(get(), 'opponent', r.choice, d, ir);
            if (pick && isReveal) picked.push(pick);
            r = finishStep(get(), 'opponent', step, pick, memo);
          }
          if (isReveal) {
            const heroes = step.kind === 'revealHeroes';
            const rest = heroes || step.restTo === 'graveyard' ? 'the GY' : 'Replen';
            showOppReveal(cardId, card.name, revealed, picked, heroes ? 'Replen' : 'its Hand', rest);
          }
          if (r.fizzle) return false;
        });
        return [...pay, ...steps];
      };

      /** Cast the first B-card the CPU wants this window into an open OB slot:
       *  reveal it, then resolve its effect one step at a time as the reveal
       *  lands, each step getting OPP_EFFECT_STEP_MS to animate. `done` fires
       *  once the last step has settled, so the next play never overlaps it. */
      const castOppSpell = (window: 'main' | 'battle', done: () => void): boolean => {
        const s = get();
        const obSlot = (['OB1', 'OB2', 'OB3', 'OB4'] as OppBSlotId[]).find((ob) => !s.opponentBBoard[ob]);
        if (!obSlot) return false;
        for (const cardId of s.opponentHand) {
          const fx = planOppSpell(cardId, window);
          if (!fx) continue;
          set((st) => ({
            opponentHand: st.opponentHand.filter((id) => id !== cardId),
            opponentBBoard: { ...st.opponentBBoard, [obSlot]: cardId },
            oppSummon: { cardId, slotId: obSlot },
          }));
          revealOppCard(cardId);
          // Overpower: each Ability Card the CPU activates gives +30 ACC this turn.
          set((st) => overpowerPatch(st, 'opponent'));
          const runStep = (i: number) => {
            if (!oppActive() || get().winner) return;
            if (i >= fx.length || fxStep(fx[i]) === false) {
              afterFx(OPP_PLAY_GAP_MS, done);
              return;
            }
            afterFx(OPP_EFFECT_STEP_MS, () => runStep(i + 1));
          };
          setTimeout(() => runStep(0), OPP_PLAY_SHOWCASE_MS);
          return true;
        }
        return false;
      };

      /** Tribute Set for the CPU: materials (and their Equipment) go to Replen,
       *  or the GY for a Commit Set; the Hero takes the first freed column. */
      const oppTributeSet = (plan: TributePlan) => {
        set((st) => {
          const opponentBoard = { ...st.opponentBoard };
          const opponentCBoard = { ...st.opponentCBoard };
          const currentHp = { ...st.currentHp };
          const currentArmorBars = { ...st.currentArmorBars };
          const sent: CardId[] = [];
          for (const o of plan.materials) {
            const id = opponentBoard[o];
            if (!id) continue;
            sent.push(id);
            opponentBoard[o] = null;
            delete currentHp[id];
            delete currentArmorBars[id];
            const oc = `OC${o[1]}` as OppCSlotId;
            const cid = opponentCBoard[oc];
            if (cid) {
              sent.push(cid);
              opponentCBoard[oc] = null;
            }
          }
          const slot = plan.materials[0];
          opponentBoard[slot] = plan.cardId;
          // Keep the best Equipment among the materials on the new Hero.
          const equips = sent.filter((id) => st.opponentCards[id]?.type === 'C');
          if (equips.length) {
            const best = equips.reduce((a, b) =>
              equipValue(st.opponentCards[b]) > equipValue(st.opponentCards[a]) ? b : a,
            );
            sent.splice(sent.indexOf(best), 1);
            opponentCBoard[`OC${slot[1]}` as OppCSlotId] = best;
          }
          return {
            opponentHand: st.opponentHand.filter((id) => id !== plan.cardId),
            opponentBoard,
            opponentCBoard,
            currentHp,
            currentArmorBars,
            ...(plan.kind === 'commit'
              ? { opponentGraveyard: [...st.opponentGraveyard, ...sent] }
              : { opponentReplen: [...st.opponentReplen, ...sent] }),
            oppSummon: { cardId: plan.cardId, slotId: slot },
          };
        });
        revealOppCard(plan.cardId);
      };


      // ---- CPU Hero abilities: on-Set triggers and activated abilities ------

      interface OppAbility { cardId: CardId; name: string; fx: OppFx[] }
      /** Heroes an ability just Set, whose own on-Set triggers run next. */
      const oppSetQueue: { cardId: CardId; kind: SetKind }[] = [];

      /** Showcase a CPU Hero's ability, then run its steps one at a time. */
      const runOppAbility = (a: OppAbility, done: () => void) => {
        playShowcase(a.cardId, a.name);
        const runStep = (i: number) => {
          if (get().winner) return;
          if (i >= a.fx.length || fxStep(a.fx[i]) === false) {
            afterFx(OPP_PLAY_GAP_MS, done);
            return;
          }
          afterFx(OPP_EFFECT_STEP_MS, () => runStep(i + 1));
        };
        fxq.whenIdle(() => runStep(0));
      };

      /** Run abilities back to back, then any on-Set triggers they caused. */
      const runOppAbilities = (list: OppAbility[], done: () => void) => {
        const next = (i: number) => {
          if (get().winner) return;
          if (i < list.length) {
            runOppAbility(list[i], () => next(i + 1));
            return;
          }
          const queued = oppSetQueue.shift();
          if (!queued) {
            done();
            return;
          }
          const more = oppOnSetAbilities(queued.cardId, queued.kind, []);
          if (!more.length) {
            next(i);
            return;
          }
          setTimeout(() => runOppAbilities(more, () => next(i)), OPP_PLAY_SHOWCASE_MS);
        };
        next(0);
      };

      /** Normal Set `id` (already removed from its pile) into CPU slot `o`. */
      const oppPlaceHero = (id: CardId, o: OppSlotId) => {
        set((st) => ({ opponentBoard: { ...st.opponentBoard, [o]: id }, oppSummon: { cardId: id, slotId: o } }));
        revealOppCard(id);
        oppSetQueue.push({ cardId: id, kind: 'normal' });
      };

      /** The on-Set (and used-as-material) triggers a CPU Hero fires for this
       *  Set, resolved through the shared On-Set engine. Optional ones only on
       *  Normal/Hard; mandatory ones always. */
      const oppOnSetAbilities = (cardId: CardId, kind: SetKind, materials: CardId[]): OppAbility[] => {
        const s = get();
        const d = cpuDifficulty();
        const smart = d !== 'easy';
        const out: OppAbility[] = [];
        const say = (name: string, r: OnSetResult) => (r.log ? { notice: makeNotice(`${name} — ${r.log}`) } : {});
        const slot = slotOfHero(s, 'opponent', cardId);
        for (const { ir } of onSetTriggers(s, 'opponent', cardId, kind)) {
          if (ir.optional && !smart) continue;
          if (onSetNeedsPick(ir)) {
            if (!onSetOptions(s, 'opponent', ir).length) continue;
            out.push({ cardId, name: ir.name, fx: [() => {
              const st = get();
              const options = onSetOptions(st, 'opponent', ir);
              if (!options.length) return false;
              const r = applyOnSetPick(st, 'opponent', ir, cpuOnSetPick(st, 'opponent', ir, options, d));
              if (!r.applied) return false;
              set({ ...r.patch, ...say(ir.name, r) });
            }] });
            continue;
          }
          if (!slot || !onSetAutoUsable(s, 'opponent', slot, ir, materials.length)) continue;
          out.push({ cardId, name: ir.name, fx: [() => {
            const st = get();
            const sl = slotOfHero(st, 'opponent', cardId);
            if (!sl) return false;
            const r = applyOnSetAuto(st, 'opponent', sl, ir, materials.length);
            if (!r.applied) return false;
            set({ ...r.patch, ...say(ir.name, r) });
            for (let i = 0; i < (r.draw ?? 0); i++) drawOpponentCard();
          }] });
        }
        if (smart) {
          for (const hit of materialTriggers(s, 'opponent', cardId, kind, materials)) {
            out.push({ cardId: hit.cardId, name: hit.ir.name, fx: [() => {
              const st = get();
              if (!materialTriggers(st, 'opponent', cardId, kind, [hit.cardId]).length) return false;
              const r = applyMaterialTrigger(st, 'opponent', hit);
              if (!r.applied) return false;
              set({ ...r.patch, ...(r.log ? { notice: makeNotice(`${hit.ir.name} — your ${r.log}`) } : {}) });
            }] });
          }
        }
        return out;
      };

      /** After a CPU Set: run its triggers (if any) before the next play. */
      const afterOppSet = (cardId: CardId, kind: SetKind, materials: CardId[], done: () => void) => {
        const list = oppOnSetAbilities(cardId, kind, materials);
        if (!list.length) {
          setTimeout(done, OPP_PLAY_STEP_MS);
          return;
        }
        setTimeout(() => runOppAbilities(list, done), OPP_PLAY_STEP_MS);
      };

      /** The next once-per-turn activated ability the CPU (Normal/Hard) wants,
       *  resolved through the shared activation engine. */
      const planOppActivation = (chainsOnly = false): OppAbility | null => {
        const s = get();
        const plan = cpuActivationPlan(s, 'opponent', cpuDifficulty(), chainsOnly);
        if (!plan) return null;
        const { sourceId, ir, costIds, targetIds } = plan;
        const name = s.opponentCards[sourceId]?.name ?? ir.name;
        return { cardId: sourceId, name: ir.name, fx: [() => {
          const deckBefore = get().opponentDeck;
          const r = applyActivation(get(), 'opponent', sourceId, ir, costIds, targetIds);
          if (!r.applied) return false;
          set({ ...r.patch, ...(r.log ? { notice: makeNotice(`${name} — ${ir.name}: ${r.log}`) } : {}) });
          if (r.setHero) oppPlaceHero(r.setHero.cardId, r.setHero.slot as OppSlotId);
          if (ir.effect.kind === 'revealSetFromDeck') {
            const revealed = deckBefore.slice(Math.max(0, deckBefore.length - ir.effect.count)).reverse();
            showOppReveal(sourceId, ir.name, revealed, r.setHero ? [r.setHero.cardId] : [], 'the field', 'Replen');
          }
        }] };
      };

      /**
       * One CPU Main-phase play, re-reading the live board each time. Easy plays
       * at most one card of each type (Hero, Equipment, Ability) per turn, never
       * tribute Sets, and casts last. Normal/Hard first use an activation that
       * sets off a chain, tribute if the field is full, cast searching spells (so
       * the new cards can be Set this turn), then tribute Set, fill every open
       * column with their best Heroes, and equip until nothing is left.
       */
      const opponentPlayStep = (played: Record<CardType, number>, done: () => void): CardType | null => {
        if (!oppActive() || get().winner) return null;
        const s = get();
        const d = cpuDifficulty();
        const easy = d === 'easy';
        const can = (t: CardType) => !easy || played[t] === 0;

        const settle = () => setTimeout(done, OPP_PLAY_STEP_MS);
        const tribute = (plan: TributePlan) => {
          const mats = plan.materials.flatMap((o) => (s.opponentBoard[o] ? [s.opponentBoard[o]!] : []));
          oppTributeSet(plan);
          afterOppSet(plan.cardId, plan.kind, mats, done);
          return 'A' as const;
        };
        if (!easy) {
          // Chain first: an activation whose cost sets off a payoff (Zero-Soldier
          // re-Setting itself) goes before Sets fill the slot it needs.
          const chain = planOppActivation(true);
          if (chain) {
            runOppAbilities([chain], done);
            return 'A';
          }
          // A full field opens a slot by tributing before spending cards on spells.
          const full = OPP_SLOT_IDS.every((o) => s.opponentBoard[o]);
          const early = can('A') ? planTribute(s, d) : null;
          if (early && full && early.materials.length >= 2) return tribute(early);
          // Overpower (Gladiator): Set it before casting Ability cards so each one buffs it.
          if (early && RULE.overpower(s.opponentCards[early.cardId]) && s.opponentHand.some((id) => s.opponentCards[id]?.type === 'B'))
            return tribute(early);
        }
        if (!easy && castOppSpell('main', done)) return 'B';

        if (can('A')) {
          const plan = planTribute(s, d);
          if (plan) return tribute(plan);
          const slot = OPP_SLOT_IDS.find((o) => !s.opponentBoard[o]);
          const cardId = slot ? pickFreeHero(s, d) : null;
          if (slot && cardId) {
            set((st) => ({
              opponentHand: st.opponentHand.filter((id) => id !== cardId),
              opponentBoard: { ...st.opponentBoard, [slot]: cardId },
              oppSummon: { cardId, slotId: slot },
            }));
            revealOppCard(cardId);
            afterOppSet(cardId, 'normal', [], done);
            return 'A';
          }
        }

        if (can('C')) {
          const eq = planEquip(s, d);
          if (eq) {
            set((st) => ({
              opponentHand: st.opponentHand.filter((id) => id !== eq.cardId),
              opponentCBoard: { ...st.opponentCBoard, [eq.slot]: eq.cardId },
              oppSummon: { cardId: eq.cardId, slotId: eq.slot },
            }));
            revealOppCard(eq.cardId);
            settle();
            return 'C';
          }
        }

        const act = planOppActivation();
        if (act) {
          runOppAbilities([act], done);
          return 'A';
        }

        if (easy && can('B') && castOppSpell('main', done)) return 'B';
        return null;
      };

      /**
       * CPU Main phase: chain plays one at a time, each showcased for a full
       * OPP_PLAY_SHOWCASE_MS and settled before the next. When nothing is left
       * to play, `onDone` receives the elapsed time so Battle can wait out the
       * Main banner when the CPU had nothing to do.
       */
      const opponentMainPhase = (played: Record<CardType, number>, onDone: (elapsedMs: number) => void) => {
        let count = 0;
        const start = Date.now();
        const playNext = () => {
          if (!oppActive()) return;
          const t = count < OPP_MAX_PLAYS ? opponentPlayStep(played, playNext) : null;
          if (!t) {
            onDone(Date.now() - start);
            return;
          }
          played[t]++;
          count++;
        };
        playNext();
      };

      /** CPU Battle phase: cast Battle-timed spells (Disarm, Standoff…) one at a
       *  time, then declare attacks and run Resolution. */
      const opponentBattlePhase = (played: Record<CardType, number>) => {
        if (!oppActive() || get().winner) return;
        // The game's first turn has no Battle, whoever takes it: Main → End.
        if (get().turn === 1) {
          finishOpponentTurn();
          return;
        }
        set((s) => ({ phase: 'battle', phaseAnnounce: s.phaseAnnounce + 1 }));
        const easy = cpuDifficulty() === 'easy';
        const next = () => {
          if (!oppActive() || get().winner) return;
          if ((!easy || played.B === 0) && castOppSpell('battle', next)) {
            played.B++;
            return;
          }
          runOppAttackRound();
        };
        next();
      };

      /**
       * Run the opponent's full auto-turn (Phase 7). Control passes here after
       * the player ends their turn. Draw -> Main (paced plays, as many as the
       * difficulty allows) -> Battle (spells, then attacks) -> Resolution, whose
       * engine shows the End banner and hands control back when done.
       */
      const runOpponentTurn = () => {
        if (get().activePlayer !== 'player') return; // already running / idempotent
        if (get().winner) return;
        set((s) => ({
          turn: s.turn + 1,
          activePlayer: 'opponent',
          // "Until the end of your turn" buffs expire as the player's turn ends.
          turnStatBuffs: {},
          attacksMade: {},
          bonusAttacks: {},
          pinnedTargets: {},
          enemyDownThisTurn: 0,
          // CPU once-per-turn abilities refresh as its turn starts.
          usedActivatedAbilities: Object.fromEntries(
            Object.entries(s.usedActivatedAbilities).filter(([id]) => !s.opponentCards[id]),
          ),
          // CPU debuffs on player Heroes ran through the player's turn.
          enemyStatDebuffs: Object.fromEntries(
            Object.entries(s.enemyStatDebuffs).filter(([id]) => !s.cardsById[id]),
          ),
          phase: 'draw',
          phaseAnnounce: s.phaseAnnounce + 1,
        }));
        drawOpponentCards();
        setTimeout(() => {
          if (!oppActive()) return;
          set((s) => ({ phase: 'main', phaseAnnounce: s.phaseAnnounce + 1 }));
          const played: Record<CardType, number> = { A: 0, B: 0, C: 0 };
          opponentMainPhase(played, (elapsed) =>
            // `elapsed` is wall-clock (already sped up); convert to paced ms.
            setTimeout(() => opponentBattlePhase(played), Math.max(0, OPP_MAIN_DURATION_MS - elapsed * cpuPace())),
          );
        }, OPP_PHASE_STEP_MS);
      };

    /** Queue the CPU-reveal popup; the queue (and so the CPU) waits until the
     *  player closes it. */
    const showOppReveal = (sourceCardId: CardId, abilityName: string, cards: CardId[], picked: CardId[], pickedTo: string, rest: string) => {
      if (!cards.length) return;
      fxq.enqueue({
        ms: 0,
        gate: true,
        start: () => set({ opponentReveal: { sourceCardId, abilityName, cards, picked, pickedTo, rest } }),
      });
    };

    /** Queue the centered amber-ripple showcase for a card's ability; it plays
     *  once earlier effects finish and clears after its window. */
    const playShowcase = (cardId: CardId, abilityName: string) => {
      fxq.enqueue({
        ms: ABILITY_SHOWCASE_MS,
        start: () => set({ abilityShowcase: { cardId, abilityName } }),
        end: () =>
          set((st) =>
            st.abilityShowcase && st.abilityShowcase.cardId === cardId
              ? { ...st, abilityShowcase: null }
              : st,
          ),
      });
    };

    /**
     * Pay a player activated ability's cost and apply its effect through the
     * shared activation engine. A moved card glides to its pile first; the
     * source Hero's showcase follows. Returns false if the picks were illegal.
     */
    const finishActivation = (sourceId: CardId, ir: AbilityIR, costIds: CardId[], targetIds: CardId[]): boolean => {
      const s = get();
      const r = applyActivation(s, 'player', sourceId, ir, costIds, targetIds);
      if (!r.applied) return false;
      // Cost glide → source showcase → the effect's own visuals, one at a time.
      if (r.movedCard) fxq.enqueue({ ms: ABILITY_COST_SEND_MS });
      if (Object.values(r.patch.board ?? s.board).includes(sourceId)) playShowcase(sourceId, ir.name);
      fxq.capture(() =>
        set({ ...r.patch, abilityTargeting: null, ...(r.log ? { notice: makeNotice(`${ir.name}: ${r.log}`) } : {}) }),
      );
      const sentReplen = (r.patch.replen ?? s.replen).filter((id) => !s.replen.includes(id) && !s.hand.includes(id) && !s.deck.includes(id));
      if (sentReplen.length) scheduleOnSentPrompt(sentReplen, 'replen');
      if (r.setHero) commitPlacement(r.setHero.cardId, 'A', r.setHero.slot as SlotId);
      return true;
    };

    /** Show an engine On-Set result for the player; false if nothing happened. */
    const applyPlayerOnSet = (r: OnSetResult, cardId: CardId, abilityName: string) => {
      if (r.notice) set({ notice: makeNotice(r.notice) });
      if (!r.applied) return false;
      playShowcase(cardId, abilityName);
      fxq.capture(() => set({ ...r.patch, ...(r.log ? { notice: makeNotice(`${abilityName} — ${r.log}`) } : {}) }));
      if (r.draw) queueDraws(r.draw);
      return true;
    };

    /**
     * Resolve a just-Set Hero's On-Set abilities for how it was Set (Normal /
     * Replen / Commit) through the shared On-Set engine. Automatic effects apply
     * immediately; the first effect that needs a pick opens `onSetChoice`
     * (optional — the player may skip). Then a material's used-as-material
     * trigger (Shadow Hack) asks yes/no. Player turn only. Forward Intel
     * reorders through repeated `onSetChoice` picks.
     */
    const runOnSetTriggers = (cardId: CardId, slotId: SlotId, info: SetInfo) => {
      if (get().activePlayer !== 'player') return;
      for (const { abilityIndex, ir } of onSetTriggers(get(), 'player', cardId, info.kind)) {
        const s = get();
        if (s.board[slotId] !== cardId) return;
        if (onSetNeedsPick(ir)) {
          if (s.onSetChoice) continue;
          const options = onSetOptions(s, 'player', ir);
          if (options.length) set({ onSetChoice: { sourceCardId: cardId, abilityIndex, abilityName: ir.name, options } });
          continue;
        }
        applyPlayerOnSet(applyOnSetAuto(s, 'player', slotId, ir, info.materials), cardId, ir.name);
      }
      const st = get();
      const hit = materialTriggers(st, 'player', cardId, info.kind, info.materialIds ?? [])[0];
      if (hit && !st.abilityPrompt && !st.onSetChoice) {
        set({ abilityPrompt: { cardId: hit.cardId, abilityIndex: hit.abilityIndex, abilityName: hit.ir.name } });
      }
    };

    /** After a send-to-pile lands, open the on-sent yes/no prompt for the first
     *  just-sent Hero whose ability triggers for that pile. Only prompts on the
     *  player's turn (a player choice) and never stacks over an open prompt or a
     *  card that has since left the pile. */
    /** Apply one engine step result for the player; false when the spell stops. */
    const applyPlayerStep = (r: StepResult, cardId: CardId) => {
      const text = r.log ? `${get().cardsById[cardId]?.name ?? 'Ability'} ${r.log}` : r.notice;
      fxq.capture(() => set({ ...r.patch, ...(text ? { notice: makeNotice(text) } : {}) }));
      if (r.sent) scheduleOnSentPrompt(r.sent.ids, r.sent.to);
      return !r.fizzle;
    };

    /** Resolve a parsed B-card spell's steps in order from `from` (cost already
     *  paid) through the shared spell engine. A step needing a pick pauses on
     *  `spellChoice`; `resolveSpellChoice` resumes at the next step. A failed
     *  condition / no legal target fizzles. */
    const runSpellSteps = (ir: SpellIR, cardId: CardId, from = 0, memo: SpellMemo = {}) => {
      // Each step resolves on its own queued beat against the live state, and
      // each card it moves gets its own beat, so the sequence reads one by one.
      const resolveAt = (i: number, memo: SpellMemo) =>
        fxq.enqueue({
          ms: 0,
          start: () => {
            if (i >= ir.steps.length || get().winner) return;
            const step = ir.steps[i];
            if (step.kind === 'draw') {
              queueDraws(step.count);
              resolveAt(i + 1, memo);
              return;
            }
            const r = beginStep(get(), 'player', step, memo);
            if (!applyPlayerStep(r, cardId)) return;
            if (r.choice) {
              set({ spellChoice: { sourceCardId: cardId, stepIndex: i, ...r.choice, memo: r.memo } });
              return;
            }
            resolveAt(i + 1, r.memo);
          },
        });
      resolveAt(from, memo);
    };

    /** Cast a B-card spell: open the Hand-cost pick if it has one, else resolve.
     *  A cost that can't be paid (no eligible Hand card) fizzles the spell. */
    const castSpell = (cardId: CardId, ir: SpellIR) => {
      if (!ir.cost) {
        runSpellSteps(ir, cardId);
        return;
      }
      const s = get();
      const options = spellCostOptions(ir, s.hand, s.cardsById);
      if (options.length === 0) return;
      set({ spellCost: { sourceCardId: cardId, to: ir.cost.to, options } });
    };

    const scheduleOnSentPrompt = (sentIds: readonly CardId[], pile: 'graveyard' | 'replen') => {
      const hits = onSentAbilities(sentIds, pile, get().cardsById);
      if (hits.length === 0) return;
      setTimeout(() => {
        const st = get();
        if (st.activePlayer !== 'player') return;
        if (st.abilityPrompt) return;
        const pileIds = pile === 'graveyard' ? st.graveyard : st.replen;
        const live = hits.find((h) => pileIds.includes(h.cardId));
        if (!live) return;
        set({
          abilityPrompt: {
            cardId: live.cardId,
            abilityIndex: live.abilityIndex,
            abilityName: live.ir.name,
          },
        });
      }, ON_SENT_PROMPT_MS);
    };

    return {
    ...initial,

    drawCard: () =>
      set((s) => {
        if (s.deck.length === 0) return s;
        const deck = s.deck.slice(0, -1);
        const topId = s.deck[s.deck.length - 1];
        return { ...s, deck, hand: [...s.hand, topId] };
      }),

    beginDrag: (cardId) =>
      set((s) => {
        if (s.activePlayer !== 'player') return s; // no input on the opponent's turn
        if (inputLocked()) return s;
        if (s.dragging !== null) return s;
        if (!s.hand.includes(cardId)) return s;
        return {
          ...s,
          hoveredCardId: null,
          dragging: {
            cardId,
            origin: 'hand',
            projectedPoint: [0, 0, 0],
            hoveredSlotId: null,
          },
        };
      }),

    updateDrag: (projectedPoint) =>
      set((s) => {
        if (s.dragging === null) return s;
        return { ...s, dragging: { ...s.dragging, projectedPoint } };
      }),

    hoverSlot: (slotId) =>
      set((s) => {
        if (s.dragging === null) return s;
        return { ...s, dragging: { ...s.dragging, hoveredSlotId: slotId } };
      }),

    dropCard: (cardId, slotId) => {
      const s = get();
      if (s.dragging === null || s.dragging.cardId !== cardId) return;
      const card = s.cardsById[cardId];
      // If a level-3+ summon is awaiting its slot, dragging the held card onto an
      // open A slot places it there (materials are already spent — don't re-open
      // the tribute picker).
      if (s.pendingSummon && s.pendingSummon.cardId === cardId) {
        set({ dragging: null });
        if (slotId) get().placePendingSummon(slotId);
        return;
      }
      // Battle-timed Ability Cards are played in your Battle phase; every
      // other card only during Main.
      if (card && slotId !== null && s.phase !== playWindow(card) && (s.phase === 'main' || s.phase === 'battle')) {
        set({ dragging: null, notice: makeNotice(wrongWindowNotice(card)) });
        return;
      }
      if (card?.type === 'C' && slotId !== null && slotId[0] === 'C' && equipRestriction(card)) {
        const hId = s.board[`A${slotId[1]}` as SlotId];
        if (!equipAllowedOn(card, hId ? s.cardsById[hId] : undefined)) {
          set({ dragging: null, notice: makeNotice(`${card.name} can only be equipped to ${equipRestriction(card)!.join(' ')} Heroes`) });
          return;
        }
      }
      if (
        card &&
        playerCanPlayNow(s, card) &&
        slotId !== null &&
        canDropCard(s.board, s.cardsById, slotId, card, s)
      ) {
        if (card.type === 'B' && abilityCardGated(card)) {
          set({ dragging: null });
          return;
        }
        if (requiresTribute(card)) {
          // Hold the card in hand and open material selection instead of placing.
          // The target slot is chosen AFTER materials are consumed (they free up
          // slots), so the drop slot itself is irrelevant here.
          set({ dragging: null, pendingTribute: { cardId } });
        } else {
          commitPlacement(cardId, card.type, slotId);
        }
        return;
      }
      // Invalid drop: keep card in hand (order preserved), end the drag.
      set({ dragging: null });
    },

    autoPlaceCard: (cardId) => {
      const s = get();
      // Quick-set only in the card's play window (Main, or Battle for
      // Battle-timed Ability Cards), and never interrupts an active drag or a
      // tribute already in progress (material picker open, or awaiting a slot).
      if (s.activePlayer !== 'player' || s.dragging !== null) return;
      if (inputLocked()) return;
      if (s.pendingTribute !== null || s.pendingSummon !== null) return;
      if (!s.hand.includes(cardId)) return;
      const card = s.cardsById[cardId];
      if (!card) return;
      if (!playerCanPlayNow(s, card)) {
        if (s.phase === 'main' || s.phase === 'battle') set({ notice: makeNotice(wrongWindowNotice(card)) });
        return;
      }
      // A tribute-summon card can't just drop into a slot — open material
      // selection (if affordable). The target slot is picked afterward, so no
      // board slot needs to be free right now.
      if (requiresTribute(card)) {
        if (!canAffordTribute(s.board, s.cardsById, card, s)) return;
        set({ pendingTribute: { cardId } });
        return;
      }
      // Next available legal slot in board order; do nothing if there is none.
      const target = validTargetSlots(s.board, card.type, equipStandsAlone(card)).find(
        (slot) =>
          card.type !== 'C' ||
          slot[0] !== 'C' ||
          equipAllowedOn(card, s.board[`A${slot[1]}` as SlotId] ? s.cardsById[s.board[`A${slot[1]}` as SlotId]!] : undefined) ||
          !equipRestriction(card),
      );
      if (!target) return;
      if (card.type === 'B' && abilityCardGated(card)) return;
      commitPlacement(cardId, card.type, target);
    },

    confirmTributeSummon: (materialSlots, keepEquipSlot = null) => {
      const s = get();
      const pending = s.pendingTribute;
      if (!pending) return;
      const card = s.cardsById[pending.cardId];
      if (!card) return;
      // Validate the selection: every slot is an occupied A slot and the
      // materials satisfy the level sum or one of the card's set permissions.
      const mats: Card[] = [];
      for (const aSlot of materialSlots) {
        if (aSlot[0] !== 'A') return;
        const mid = s.board[aSlot];
        const mc = mid ? s.cardsById[mid] : undefined;
        if (!mc || setThisTurn(mid!, s)) return;
        mats.push(mc);
      }
      const kind = tributeSetKind(card, mats);
      if (!kind) return;
      // The kept Equipment must belong to one of the materials.
      const keep =
        keepEquipSlot &&
        materialSlots.some((a) => `C${a[1]}` === keepEquipSlot) &&
        s.board[keepEquipSlot]
          ? { cardId: s.board[keepEquipSlot]!, from: keepEquipSlot }
          : null;
      // Send each material A-card (and its linked C-card) away: Commit Set →
      // GRAVEYARD, Replen Set → replen pile.
      const toGraveyard = kind === 'commit';
      const board = { ...s.board };
      const replen = [...s.replen];
      const graveyard = [...s.graveyard];
      const sink = toGraveyard ? graveyard : replen;
      const sent: CardId[] = [];
      for (const aSlot of materialSlots) {
        sink.push(board[aSlot]!);
        sent.push(board[aSlot]!);
        board[aSlot] = null;
        const cSlot = `C${aSlot[1]}` as SlotId;
        if (board[cSlot] && cSlot !== keep?.from) {
          sink.push(board[cSlot]!);
          sent.push(board[cSlot]!);
          board[cSlot] = null;
        }
      }
      const setTurnAttack = parseAbilities(card.abilities).some(
        (ir) =>
          ir.effect.kind === 'attackOnSetTurn' &&
          ir.effect.setKind === kind &&
          mats.every((m) => {
            const req = (ir.effect as Extract<AbilityIR['effect'], { kind: 'attackOnSetTurn' }>).materials;
            return (!req.subType || m.subType === req.subType) && (!req.allegiance || m.allegiance === req.allegiance);
          }),
      );
      set({ board, replen, graveyard, pendingTribute: null,
        pendingSummon: {
          cardId: pending.cardId,
          setKind: toGraveyard ? 'commit' : 'replen',
          materials: materialSlots.length,
          materialIds: materialSlots.map((a) => s.board[a]!),
          ...(setTurnAttack ? { setTurnAttack: true } : {}),
          ...(keep ? { keptEquip: keep } : {}),
        },
      });
      scheduleOnSentPrompt(sent, toGraveyard ? 'graveyard' : 'replen');
    },

    cancelTributeSummon: () => set(() => ({ pendingTribute: null })),

    placePendingSummon: (slotId) => {
      const s = get();
      const pending = s.pendingSummon;
      if (!pending) return;
      // Only an empty A slot is a valid summon target.
      if (slotId[0] !== 'A' || s.board[slotId] !== null) return;
      set({ pendingSummon: null });
      // Run the normal placement + summon showcase for the held card.
      commitPlacement(pending.cardId, 'A', slotId, {
        kind: pending.setKind ?? 'replen',
        materials: pending.materials ?? 0,
        materialIds: pending.materialIds ?? [],
      });
      const kept = pending.keptEquip;
      if (kept) {
        const to = linkedCSlot(slotId);
        set((st) => {
          if (st.board[kept.from] !== kept.cardId || to === kept.from) return {};
          // Target column already holds Equipment: the kept card can't fit, so it
          // follows the materials after all.
          if (st.board[to]) {
            return pending.setKind === 'commit'
              ? { board: { ...st.board, [kept.from]: null }, graveyard: [...st.graveyard, kept.cardId] }
              : { board: { ...st.board, [kept.from]: null }, replen: [...st.replen, kept.cardId] };
          }
          return { board: { ...st.board, [kept.from]: null, [to]: kept.cardId } };
        });
      }
      if (pending.setTurnAttack) set((st) => ({ setTurnAttack: { ...st.setTurnAttack, [pending.cardId]: true } }));
    },

    returnToHand: (cardId) =>
      set((s) => {
        if (s.dragging === null || s.dragging.cardId !== cardId) return s;
        return { ...s, dragging: null };
      }),

    hoverCard: (cardId) =>
      set((s) => {
        // Only hand cards can be hovered; ignore while dragging.
        const next = cardId !== null && s.dragging === null && s.hand.includes(cardId) ? cardId : null;
        if (next === s.hoveredCardId) return s;
        return { ...s, hoveredCardId: next };
      }),

    selectCard: (cardId) =>
      set((s) => {
        // null closes the panel. Any existing card can be inspected — from the
        // hand, the board, or a pile-search window (deck/graveyard/replen).
        if (cardId === null) {
          return s.selectedCardId === null ? s : { ...s, selectedCardId: null };
        }
        if (!s.cardsById[cardId] && !s.opponentCards[cardId]) return s;
        if (s.selectedCardId === cardId) return s;
        return { ...s, selectedCardId: cardId };
      }),

    activateAbility: (cardId, abilityIndex) => {
      const s = get();
      if (s.activePlayer !== 'player' || s.phase !== 'main' || s.abilityTargeting) return;
      if (inputLocked()) return;
      const card = s.cardsById[cardId];
      if (!card || !card.abilities || abilityIndex < 0 || abilityIndex >= card.abilities.length) return;
      const ir = parseAbility(card.abilities[abilityIndex]);
      // Shared engine gate: on the field, unused, conditions met, payable, feasible.
      if (!activationUsable(s, 'player', cardId, ir)) return;

      // Abilities with a card-pick cost or a target open the selection modal;
      // they resolve in chooseAbilityCost / chooseAbilityTargets.
      const pickCost = costPick(ir) !== null;
      if (pickCost || needsTarget(ir)) {
        set({
          abilityTargeting: {
            sourceCardId: cardId,
            abilityIndex,
            abilityName: ir.name,
            step: pickCost ? 'cost' : 'target',
            costCardIds: [],
          },
        });
        return;
      }
      finishActivation(cardId, ir, [], []);
    },

    activateContinuous: (cardId) => {
      const s = get();
      if (!continuousActivatableNow(s, cardId)) return;
      if (inputLocked()) return;
      const r = activateScavenge(s, 'player', cardId);
      if (r) set({ ...r.patch, notice: makeNotice(r.notice) });
    },

    chooseAbilityCost: (picked) => {
      const s = get();
      const at = s.abilityTargeting;
      if (!at || at.step !== 'cost') return;
      const source = s.cardsById[at.sourceCardId];
      if (!source || !source.abilities) return;
      const ir = parseAbility(source.abilities[at.abilityIndex]);
      const pick = costPick(ir);
      const ids = [...new Set(Array.isArray(picked) ? picked : [picked])];
      const legal = costOptions(s, 'player', at.sourceCardId, ir);
      if (!pick || ids.length < pick.min || ids.length > pick.max || !ids.every((id) => legal.includes(id))) return;
      if (needsTarget(ir)) {
        set({ abilityTargeting: { ...at, step: 'target', costCardIds: ids } });
        return;
      }
      finishActivation(at.sourceCardId, ir, ids, []);
    },

    chooseAbilityTarget: (targetId) => get().chooseAbilityTargets([targetId]),

    chooseAbilityTargets: (targetIds) => {
      const s = get();
      const at = s.abilityTargeting;
      if (!at || at.step !== 'target') return;
      const source = s.cardsById[at.sourceCardId];
      if (!source || !source.abilities) return;
      const ir = parseAbility(source.abilities[at.abilityIndex]);
      const ids = [...new Set(targetIds)];
      if (ids.length > maxTargets(ir)) return;
      if (ids.length === 0 && ir.effect.kind !== 'revealSetFromDeck') return;
      if (!ids.every((id) => targetOptions(s, 'player', at.sourceCardId, ir).includes(id))) return;
      finishActivation(at.sourceCardId, ir, at.costCardIds, ids);
    },
    resolveCounterPrompt: (accept) => {
      const p = get().counterPrompt;
      if (!p) return;
      set({ counterPrompt: null });
      if (accept) counterTransform('player', p.cardId);
      nextCounterThreshold();
      // The End-phase hand-off waits on this prompt; resume it once answered.
      if (!get().counterPrompt) {
        setTimeout(() => {
          const s = get();
          if (s.phase === 'end' && s.activePlayer === 'player' && !s.counterPrompt) runOpponentTurn();
        }, END_PHASE_DWELL_MS);
      }
    },

    cancelAbilityTargeting: () => {
      const s = get();
      const at = s.abilityTargeting;
      const ability = at ? s.cardsById[at.sourceCardId]?.abilities?.[at.abilityIndex] : undefined;
      const ir = ability ? parseAbility(ability) : null;
      // Revealed cards can't be un-seen: declining the pick still resolves the reveal.
      if (at && ir && at.step === 'target' && ir.effect.kind === 'revealSetFromDeck' && finishActivation(at.sourceCardId, ir, at.costCardIds, [])) return;
      set({ abilityTargeting: null });
    },

    resolveOnSetChoice: (pick) => {
      const s = get();
      const ch = s.onSetChoice;
      if (!ch) return;
      if (pick === null) {
        set({ onSetChoice: null });
        // Forward Intel: keep whatever was already placed, the rest beneath it as-is.
        if (ch.ordered?.length) applyPlayerOnSet(reorderDeckTop(get(), 'player', [...ch.ordered, ...ch.options]), ch.sourceCardId, ch.abilityName);
        return;
      }
      if (!ch.options.includes(pick)) return;
      const ir = parseAbility(s.cardsById[ch.sourceCardId]?.abilities?.[ch.abilityIndex] ?? '');
      if (ir.effect.kind === 'peekDeckTop') {
        // Forward Intel: each pick is the next card to draw; the last one falls into place.
        const ordered = [...(ch.ordered ?? []), pick];
        const rest = ch.options.filter((id) => id !== pick);
        if (rest.length > 1) {
          set({ onSetChoice: { ...ch, options: rest, ordered } });
          return;
        }
        set({ onSetChoice: null });
        applyPlayerOnSet(reorderDeckTop(get(), 'player', [...ordered, ...rest]), ch.sourceCardId, ch.abilityName);
        return;
      }
      set({ onSetChoice: null });
      applyPlayerOnSet(applyOnSetPick(get(), 'player', ir, pick), ch.sourceCardId, ch.abilityName);
    },

    resolveSpellCost: (pick) => {
      const s = get();
      const sc = s.spellCost;
      if (!sc || !sc.options.includes(pick)) return;
      const ir = parseSpell(s.cardsById[sc.sourceCardId]?.effect);
      const hand = s.hand.filter((id) => id !== pick);
      if (sc.to === 'graveyard') set({ hand, graveyard: [...s.graveyard, pick], spellCost: null });
      else set({ hand, replen: [...s.replen, pick], spellCost: null });
      scheduleOnSentPrompt([pick], sc.to);
      // The paid card lands in its pile before the spell's steps start.
      fxq.enqueue({ ms: SEQ_BEAT_MS });
      if (ir) runSpellSteps(ir, sc.sourceCardId);
    },

    resolveSpellChoice: (pick) => {
      const s = get();
      const sc = s.spellChoice;
      if (!sc) return;
      if (pick === null ? !sc.optional : !sc.options.includes(pick)) return;
      const ir = parseSpell(s.cardsById[sc.sourceCardId]?.effect);
      const step = ir?.steps[sc.stepIndex];
      set({ spellChoice: null });
      if (!ir || !step) return;
      const r = finishStep(get(), 'player', step, pick, sc.memo ?? {});
      if (!applyPlayerStep(r, sc.sourceCardId)) return;
      if (r.choice) {
        set({ spellChoice: { sourceCardId: sc.sourceCardId, stepIndex: sc.stepIndex, ...r.choice, memo: r.memo } });
        return;
      }
      runSpellSteps(ir, sc.sourceCardId, sc.stepIndex + 1, r.memo);
    },

    resolveAbilityPrompt: (accept) => {
      const s = get();
      const p = s.abilityPrompt;
      if (!p) return;
      set({ abilityPrompt: null });
      if (!accept) return;
      const card = s.cardsById[p.cardId];
      if (!card || !card.abilities || p.abilityIndex < 0 || p.abilityIndex >= card.abilities.length) {
        return;
      }
      if (p.abilityName === 'Unnerving Survival') {
        unnervingSet(store, 'player', p.cardId);
        return;
      }
      const ir = parseAbility(card.abilities[p.abilityIndex]);
      if (ir.trigger === 'usedAsMaterial') {
        const r = applyMaterialTrigger(get(), 'player', { cardId: p.cardId, abilityIndex: p.abilityIndex, ir });
        playShowcase(p.cardId, ir.name);
        if (r.applied) fxq.capture(() => set(r.patch));
        return;
      }
      if (ir.trigger !== 'onSentToPile') return;
      // Flash the card's activation showcase (it briefly pops from its pile).
      playShowcase(p.cardId, ir.name);
      if (ir.effect.kind === 'draw') queueDraws(ir.effect.count);
    },

    activatePileAbility: (cardId) => {
      const s = get();
      if (s.activePlayer !== 'player' || s.phase !== 'main') return;
      if (inputLocked()) return;
      const card = s.cardsById[cardId];
      if (!card) return;
      const pile: 'graveyard' | 'replen' | null = s.replen.includes(cardId)
        ? 'replen'
        : s.graveyard.includes(cardId)
          ? 'graveyard'
          : null;
      if (!pile) return;
      const hit = pileActivatedAbilityFor(card, pile);
      if (!hit) return;
      if (hit.ir.effect.kind === 'returnSelfToHand') {
        if (pile === 'replen') {
          set({
            replen: s.replen.filter((id) => id !== cardId),
            hand: [...s.hand, cardId],
            pileSearch: null,
          });
        } else {
          set({
            graveyard: s.graveyard.filter((id) => id !== cardId),
            hand: [...s.hand, cardId],
            pileSearch: null,
          });
        }
      }
      // Flash the activation showcase as the card travels back to the Hand.
      playShowcase(cardId, hit.ir.name);
    },

    resolveCombatPrompt: (accept) => {
      const s = get();
      const cp = s.combatPrompt;
      if (!cp) return;
      const rest = s.pendingCombatQueue ?? [];
      set({ combatPrompt: null, pendingCombatQueue: null });
      // Apply the paused attacker's hit (bunker-bust on accept, normal on decline),
      // then resume Resolution with the remaining attackers.
      applyCombatHit(cp.sourceSlot, accept);
      afterPlayerAttack(rest);
    },

    destroyZoneA: () => {
      const s = get();
      const occupiedA = (['A1', 'A2', 'A3', 'A4'] as SlotId[]).filter(
        (slot) => s.board[slot] !== null,
      );
      if (occupiedA.length === 0) return;
      const aSlot = occupiedA[Math.floor(Math.random() * occupiedA.length)];
      const aCard = s.board[aSlot] as CardId;
      const cSlot = `C${aSlot[1]}` as SlotId;
      const cCard = s.board[cSlot];
      const board = { ...s.board, [aSlot]: null };
      const sent: CardId[] = [aCard];
      if (cCard !== null) {
        board[cSlot] = null;
        sent.push(cCard);
      }
      set({
        board,
        graveyard: [...s.graveyard, ...sent],
        playerHeroLosses: [...s.playerHeroLosses, { cardId: aCard, turn: s.turn }],
      });
      scheduleOnSentPrompt(sent, 'graveyard');
    },

    destroyZoneB: () =>
      set((s) => {
        const occupiedB = (['B1', 'B2', 'B3', 'B4'] as SlotId[]).filter(
          (slot) => s.board[slot] !== null,
        );
        if (occupiedB.length === 0) return s;
        const bSlot = occupiedB[Math.floor(Math.random() * occupiedB.length)];
        const bCard = s.board[bSlot] as CardId;
        return {
          ...s,
          board: { ...s.board, [bSlot]: null },
          graveyard: [...s.graveyard, bCard],
        };
      }),

    replenZoneA: () =>
      set((s) => {
        const occupiedA = (['A1', 'A2', 'A3', 'A4'] as SlotId[]).filter(
          (slot) => s.board[slot] !== null,
        );
        if (occupiedA.length === 0) return s;
        const aSlot = occupiedA[Math.floor(Math.random() * occupiedA.length)];
        const aCard = s.board[aSlot] as CardId;
        const cSlot = `C${aSlot[1]}` as SlotId;
        const cCard = s.board[cSlot];
        const board = { ...s.board, [aSlot]: null };
        const sent: CardId[] = [aCard];
        if (cCard !== null) {
          board[cSlot] = null;
          sent.push(cCard);
        }
        return { ...s, board, replen: [...s.replen, ...sent] };
      }),

    disturbDeck: () =>
      set((s) => {
        if (s.deck.length === 0) return s;
        const topId = s.deck[s.deck.length - 1];
        return {
          ...s,
          deck: s.deck.slice(0, -1),
          replen: [...s.replen, topId],
        };
      }),

    shuffleDeck: () => beginShuffle(),

    replenIntoDeck: () => {
      // Nothing in Replen: no shuffle (and no shuffle animation).
      if (get().replen.length === 0) return;
      beginShuffle((s) => ({ deck: [...s.deck, ...s.replen], replen: [] }));
    },

    // "Shuffle graveyard into deck" routes through the replen pile: the cards
    // land (shuffled) in replen, which itself folds back into the deck at End.
    graveyardIntoDeck: () =>
      set((s) => ({
        replen: shuffleArray([...s.replen, ...s.graveyard]),
        graveyard: [],
      })),

    handIntoDeck: () =>
      beginShuffle((s) => ({
        deck: [...s.deck, ...s.hand],
        hand: [],
        hoveredCardId: null,
      })),

    openPileSearch: (source) => set(() => ({ pileSearch: source })),

    closePileSearch: () => set(() => ({ pileSearch: null })),

    beginDrawPhase: () => goToPhase('draw'),

    chooseDifficulty: (d) => {
      if (get().difficulty) return;
      set({ difficulty: d });
      startOpening();
    },

    chooseDeck: (id) =>
      set((s) =>
        s.playerDeckId || s.difficulty
          ? s
          : // The CPU's opening hand is dealt with the player's, after the shuffle.
            { playerDeckId: id, ...createDeckState(PLAYABLE_DECKS[id].list, PLAYABLE_DECKS[otherDeck(id)].list, Math.random, false) },
      ),

    offerMulligan: () => set((s) => (s.mulligan === null && s.phaseAnnounce === 0 ? { mulligan: 'offer' } : s)),

    resolveMulligan: (take) => {
      const s = get();
      if (s.mulligan !== 'offer') return;
      set({ mulligan: 'done' });
      if (shouldMulligan(s.opponentHand, s.opponentCards, s.difficulty ?? 'easy')) {
        set((st) => {
          const deck = shuffleArray([...st.opponentDeck, ...st.opponentHand]);
          const hand = deck.splice(Math.max(0, deck.length - OPENING_HAND_SIZE)).reverse();
          return { opponentDeck: deck, opponentHand: hand, notice: makeNotice('Opponent took a mulligan') };
        });
      }
      if (!take) {
        startCoinFlip();
        return;
      }
      beginShuffle((st) => ({ deck: [...st.deck, ...st.hand], hand: [], hoveredCardId: null }));
      const redrawAt = SHUFFLE_SPREAD_MS + 250;
      setTimeout(() => drawStaggered(OPENING_HAND_SIZE), redrawAt);
      setTimeout(() => startCoinFlip(), redrawAt + OPENING_HAND_SIZE * MULTI_DRAW_STAGGER_MS + 700);
    },

    advancePhase: () => {
      if (get().activePlayer !== 'player') return; // opponent auto-plays its turn
      if (inputLocked()) return;
      const phase = get().phase;
      // No attacks on the first turn of the game: Main goes straight to End.
      if (phase === 'main') goToPhase(get().turn === 1 ? 'end' : 'battle');
      else if (phase === 'battle') goToPhase('resolution');
      else if (phase === 'end') runOpponentTurn();
      // Draw and Resolution advance themselves; ignore manual clicks then.
    },

    aimAttack: (slotId) =>
      set((s) => {
        if (s.activePlayer !== 'player') return s;
        if (s.phase !== 'battle') return s;
        if (inputLocked()) return s;
        if (slotId[0] !== 'A' || !s.board[slotId]) return s;
        // A Hero Set this turn can't attack unless a Weapon was equipped to it.
        if (!heroCanAttack(s, 'player', slotId)) return s;
        // Clicking the source that's already aiming cancels the aim.
        if (s.targeting === slotId) return { targeting: null, aimPoint: null };
        // Begin aiming this source; drop its previous target so the old arrow
        // clears until a new one is picked. The live arrow tip starts at the
        // source until the pointer moves.
        const attackTargets = { ...s.attackTargets };
        delete attackTargets[slotId];
        const weaponStrikes = { ...s.weaponStrikes };
        delete weaponStrikes[slotId];
        return { targeting: slotId, attackTargets, weaponStrikes, aimPoint: null };
      }),

    assignTarget: (oppSlot, weapon = false) => {
      const rp = get().retargetPrompt;
      if (rp) {
        // Mid-Resolution retarget: the fallen target's attacker picks anew.
        const s = get();
        if (s.phase !== 'resolution' || weapon || !s.opponentBoard[oppSlot]) return;
        const verdict = targetLegality(s, rp.sourceSlot, oppSlot);
        if (!verdict.ok) {
          set({ notice: makeNotice(verdict.reason) });
          return;
        }
        const rest = s.pendingCombatQueue ?? [];
        set({
          attackTargets: { ...s.attackTargets, [rp.sourceSlot]: oppSlot },
          retargetPrompt: null,
          pendingCombatQueue: null,
          targeting: null,
          aimPoint: null,
        });
        strikePlayerAttack(rp.sourceSlot, rest);
        return;
      }
      set((s) => {
        if (s.phase !== 'battle' || !s.targeting) return s;
        if (!s.opponentBoard[oppSlot]) return s;
        const src = s.targeting;
        const weaponStrikes = { ...s.weaponStrikes };
        delete weaponStrikes[src];
        const verdict = targetLegality(s, src, oppSlot);
        if (weapon) {
          const pin = activePinSlot(s, src);
          if (pin) {
            return { notice: makeNotice(`Moonrise Ambush: this attack must target ${s.opponentCards[s.opponentBoard[pin]!]?.name}`) };
          }
          if (!canStrikeWeapon(s, src, oppSlot)) return s;
          weaponStrikes[src] = true;
        } else if (!verdict.ok) {
          return { notice: makeNotice(verdict.reason) };
        }
        return {
          attackTargets: { ...s.attackTargets, [src]: oppSlot },
          weaponStrikes,
          targeting: null,
          aimPoint: null,
        };
      });
    },

    standDown: () => {
      const s = get();
      const rp = s.retargetPrompt;
      if (!rp) return;
      const rest = s.pendingCombatQueue ?? [];
      set({ retargetPrompt: null, pendingCombatQueue: null, targeting: null, aimPoint: null, activeAttacker: null });
      setTimeout(() => runPlayerAttacks(rest), ATTACK_GAP_MS);
    },

    cancelTargeting: () => set((s) => (s.retargetPrompt ? s : { targeting: null, aimPoint: null })),

    setAimPoint: (point) =>
      set((s) => (s.targeting ? { aimPoint: point } : s)),

    reset: () => {
      fxq.clear();
      openingEpoch++;
      set(() => ({ ...get(), ...createInitialState(Math.random, undefined, undefined, false), handTargets: [], fieldHolds: [], deckHolds: [], opponentReveal: null }));
    },

    closeOpponentReveal: () => {
      if (!get().opponentReveal) return;
      set({ opponentReveal: null });
      fxq.release();
    },
    };
  });
  trackFieldEntries(store);
  trackOppGraveyard(store);
  trackEquipment(store);
  trackWingman(store);
  trackUnnervingSurvival(store);
  trackUnconfirmedKill(store);
  trackHandTargets(store, fxq);
  trackFieldHolds(store, fxq);
  trackDeckHolds(store, fxq);
  return store;
}

/** How long an enemy-targeted Hand card flashes in place, then how long its
 *  glide to the pile is given before the visual entry is dropped. */
export const HAND_TARGET_FLASH_MS = 1600;
export const HAND_TARGET_TRAVEL_MS = 900;

/**
 * Flag Hand cards an enemy effect sends to Replen / the GY (e.g. Supply
 * Disruption): CPU Hand cards that leave on the player's turn, and player Hand
 * cards that leave on the CPU's turn. The renderers hold each one in its old
 * fan spot with a pulsing ring, then let it glide to its pile.
 */
function trackHandTargets(store: StoreApi<GameStore>, fxq: FxQueue) {
  store.subscribe((s, prev) => {
    const sides = [
      { side: 'opponent' as const, turn: 'player', hand: [s.opponentHand, prev.opponentHand], replen: s.opponentReplen, gy: s.opponentGraveyard },
      { side: 'player' as const, turn: 'opponent', hand: [s.hand, prev.hand], replen: s.replen, gy: s.graveyard },
    ];
    const added: HandTarget[] = [];
    for (const { side, turn, hand: [now, before], replen, gy } of sides) {
      if (now === before || s.activePlayer !== turn || prev.activePlayer !== turn) continue;
      before.forEach((id, fromIndex) => {
        if (now.includes(id)) return;
        const to = replen.includes(id) ? 'replen' : gy.includes(id) ? 'graveyard' : null;
        if (!to) return;
        const toIndex = (to === 'replen' ? replen : gy).indexOf(id);
        added.push({ cardId: id, side, to, fromIndex, fromCount: before.length, toIndex, phase: 'queued' });
      });
    }
    if (!added.length) return;
    const ids = new Set(added.map((t) => t.cardId));
    const toPhase = (phase: HandTarget['phase']) => () =>
      store.setState((st) => ({ handTargets: (st.handTargets ?? []).map((t) => (ids.has(t.cardId) ? { ...t, phase } : t)) }));
    store.setState((st) => ({ handTargets: [...(st.handTargets ?? []).filter((t) => !ids.has(t.cardId)), ...added] }));
    fxq.enqueue({ ms: HAND_TARGET_FLASH_MS, start: toPhase('flash') });
    fxq.enqueue({
      ms: HAND_TARGET_TRAVEL_MS,
      start: toPhase('travel'),
      end: () => store.setState((st) => ({ handTargets: (st.handTargets ?? []).filter((t) => !ids.has(t.cardId)) })),
    });
  });
}

/**
 * Hold cards an ability moves off the field (destroyed, sent to Replen,
 * returned to Hand) in their old slot until their queued beat, so they leave
 * after the ability's showcase instead of during it. Cards removed together
 * leave together. Only effects run under `fxq.capture` are held.
 */
function trackFieldHolds(store: StoreApi<GameStore>, fxq: FxQueue) {
  store.subscribe((s, prev) => {
    if (!fxq.capturing()) return;
    const boards = [
      { side: 'player' as const, now: [s.board], before: [prev.board] },
      {
        side: 'opponent' as const,
        now: [s.opponentBoard, s.opponentBBoard, s.opponentCBoard],
        before: [prev.opponentBoard, prev.opponentBBoard, prev.opponentCBoard],
      },
    ];
    const added: FieldHold[] = [];
    for (const { side, now, before } of boards) {
      if (now.every((b, i) => b === before[i])) continue;
      const still = new Set(now.flatMap((b) => Object.values(b as Record<string, CardId | null>)));
      for (const b of before) {
        for (const [slot, id] of Object.entries(b as Record<string, CardId | null>)) {
          if (id && !still.has(id)) added.push({ cardId: id, side, slot });
        }
      }
    }
    if (!added.length) return;
    const ids = new Set(added.map((h) => h.cardId));
    store.setState((st) => ({ fieldHolds: [...(st.fieldHolds ?? []).filter((h) => !ids.has(h.cardId)), ...added] }));
    fxq.enqueue({
      ms: GRAVEYARD_TRAVEL_MS,
      start: () => store.setState((st) => ({ fieldHolds: (st.fieldHolds ?? []).filter((h) => !ids.has(h.cardId)) })),
    });
  });
}

/**
 * The queue's Deck rule, for every card's ability (player and CPU): cards an
 * effect pulls off a Deck move one per beat, never together. Pulls into the
 * Hand or onto the field go first (draws, tutors, Sets, equips), then cards
 * sent to Replen / the GY (Disturb, mills), each top card first. Each waits on
 * its Deck spot until its beat. Field removals from the same change (costs,
 * destroys) leave together, before these. Only effects run under
 * `fxq.capture` are sequenced; cards revealed into limbo are left alone.
 */
function trackDeckHolds(store: StoreApi<GameStore>, fxq: FxQueue) {
  // Cards revealed off a Deck into limbo (a pick popup). When they later land,
  // they leave from the Deck top one per beat like any other Deck pull.
  const limbo = new Set<CardId>();
  store.subscribe((s, prev) => {
    if (limbo.size) {
      const sides = [
        { side: 'player' as const, deck: s.deck, hand: s.hand, boards: [s.board], piles: [s.replen, s.graveyard] },
        {
          side: 'opponent' as const,
          deck: s.opponentDeck,
          hand: s.opponentHand,
          boards: [s.opponentBoard, s.opponentBBoard, s.opponentCBoard],
          piles: [s.opponentReplen, s.opponentGraveyard],
        },
      ];
      const landed: DeckHold[] = [];
      for (const { side, deck, hand, boards, piles } of sides) {
        let index = deck.length;
        for (const id of [...limbo]) {
          if (deck.includes(id)) {
            limbo.delete(id);
            continue;
          }
          const keep = hand.includes(id) || boards.some((b) => Object.values(b).includes(id));
          const drop = piles.some((p) => p.includes(id));
          if (!keep && !drop) continue;
          limbo.delete(id);
          landed.push({ cardId: id, side, index: index++ });
        }
      }
      if (landed.length) {
        const ids = new Set(landed.map((h) => h.cardId));
        store.setState((st) => ({ deckHolds: [...(st.deckHolds ?? []).filter((h) => !ids.has(h.cardId)), ...landed] }));
        for (const h of landed) {
          fxq.enqueue({
            ms: SEQ_BEAT_MS,
            start: () => store.setState((st) => ({ deckHolds: (st.deckHolds ?? []).filter((d) => d.cardId !== h.cardId) })),
          });
        }
      }
    }
    for (const [now, before] of [[s.deck, prev.deck], [s.opponentDeck, prev.opponentDeck]] as const) {
      if (now === before) continue;
      for (const id of before) {
        if (now.includes(id)) continue;
        const somewhere =
          s.hand.includes(id) || s.opponentHand.includes(id) ||
          s.replen.includes(id) || s.graveyard.includes(id) ||
          s.opponentReplen.includes(id) || s.opponentGraveyard.includes(id) ||
          Object.values(s.board).includes(id) ||
          [s.opponentBoard, s.opponentBBoard, s.opponentCBoard].some((b) => Object.values(b).includes(id));
        if (!somewhere) limbo.add(id);
      }
    }
  });
  store.subscribe((s, prev) => {
    if (!fxq.capturing()) return;
    const sides = [
      {
        side: 'player' as const,
        deck: [s.deck, prev.deck],
        keep: (id: CardId) => s.hand.includes(id) || Object.values(s.board).includes(id),
        discard: (id: CardId) => s.replen.includes(id) || s.graveyard.includes(id),
      },
      {
        side: 'opponent' as const,
        deck: [s.opponentDeck, prev.opponentDeck],
        keep: (id: CardId) =>
          s.opponentHand.includes(id) ||
          [s.opponentBoard, s.opponentBBoard, s.opponentCBoard].some((b) => Object.values(b).includes(id)),
        discard: (id: CardId) => s.opponentReplen.includes(id) || s.opponentGraveyard.includes(id),
      },
    ];
    const keep: DeckHold[] = [];
    const discard: DeckHold[] = [];
    for (const { side, deck: [now, before], keep: kept, discard: dropped } of sides) {
      if (now === before) continue;
      before.forEach((id, index) => {
        if (now.includes(id)) return;
        if (kept(id)) keep.push({ cardId: id, side, index });
        else if (dropped(id)) discard.push({ cardId: id, side, index });
      });
    }
    const topFirst = (a: DeckHold, b: DeckHold) => b.index - a.index;
    const added = [...keep.sort(topFirst), ...discard.sort(topFirst)];
    if (!added.length) return;
    const ids = new Set(added.map((h) => h.cardId));
    store.setState((st) => ({ deckHolds: [...(st.deckHolds ?? []).filter((h) => !ids.has(h.cardId)), ...added] }));
    for (const h of added) {
      fxq.enqueue({
        ms: SEQ_BEAT_MS,
        start: () => store.setState((st) => ({ deckHolds: (st.deckHolds ?? []).filter((d) => d.cardId !== h.cardId) })),
      });
    }
  });
}

/** Disruptive Precision: can the aiming player Hero in `src` strike the Weapon
 *  equipped to the CPU Hero in `oppSlot` this turn? */
export function canStrikeWeapon(s: GameState, src: SlotId, oppSlot: OppSlotId): boolean {
  return canStrikeWeaponFor(s, 'player', src, oppSlot);
}

/**
 * Field bookkeeping shared by every placement / removal path: stamp the turn a
 * Hero arrives on either A-board (the Set-turn attack rule), and drop counters,
 * Set-turn flags and per-card debuffs for cards that left the field.
 */
function trackFieldEntries(store: StoreApi<GameStore>) {
  store.subscribe((s, prev) => {
    if (
      s.board === prev.board &&
      s.opponentBoard === prev.opponentBoard &&
      s.opponentCBoard === prev.opponentCBoard &&
      s.opponentBBoard === prev.opponentBBoard
    )
      return;
    const aIds = (b: Record<string, CardId | null>, prefix: string) =>
      Object.entries(b).flatMap(([k, id]) => (id && k.startsWith(prefix) && /\d$/.test(k) ? [id] : []));
    const heroes = [...aIds(s.board, 'A'), ...aIds(s.opponentBoard, 'O')];
    const prevHeroes = new Set([...aIds(prev.board, 'A'), ...aIds(prev.opponentBoard, 'O')]);
    const onField = new Set<CardId>(
      [s.board, s.opponentBoard, s.opponentCBoard, s.opponentBBoard].flatMap((b) =>
        Object.values(b).filter((id): id is CardId => Boolean(id)),
      ),
    );
    let changed = false;
    const heroSetTurn = { ...s.heroSetTurn };
    for (const id of heroes) {
      if (!prevHeroes.has(id)) {
        heroSetTurn[id] = s.turn;
        changed = true;
      }
    }
    const prune = <T,>(m: Record<CardId, T>): Record<CardId, T> => {
      const out = { ...m };
      for (const k of Object.keys(out)) {
        if (!onField.has(k)) {
          delete out[k];
          changed = true;
        }
      }
      return out;
    };
    const next = {
      heroSetTurn: prune(heroSetTurn),
      setTurnAttack: prune(s.setTurnAttack),
      counters: prune(s.counters),
      enemyStatDebuffs: prune(s.enemyStatDebuffs),
      untargetableTurn: prune(s.untargetableTurn),
      attackLockTurn: prune(s.attackLockTurn),
      armorLockTurn: prune(s.armorLockTurn),
      bonusAttacks: prune(s.bonusAttacks),
      attacksMade: prune(s.attacksMade),
      pinnedTargets: prune(s.pinnedTargets),
      oppTurnStatBuffs: prune(s.oppTurnStatBuffs),
      forcedTarget: s.forcedTarget && onField.has(s.forcedTarget) ? s.forcedTarget : null,
      oppForcedTarget: s.oppForcedTarget && onField.has(s.oppForcedTarget.cardId) ? s.oppForcedTarget : null,
    };
    if (next.forcedTarget !== s.forcedTarget || next.oppForcedTarget !== s.oppForcedTarget) changed = true;
    if (changed) store.setState(next);
  });
}

/**
 * Keep live HP / Armor Bars in step with Equipment. Gaining a bonus raises a
 * damaged Hero's current value by the same amount; losing one clamps it to the
 * new maximum. Ballistic Armor Plate is destroyed once its Hero loses a bar.
 */
function trackEquipment(store: StoreApi<GameStore>) {
  const applied = new Map<CardId, { hp: number; bars: number }>();
  // Bar count when a bar-loss Equipment attached to a Hero (keyed
  // "equip|hero", so a kept Equipment re-arms on its new Hero).
  const attachBars = new Map<string, number>();
  const sides = [
    { side: 'player' as const, slots: ['A1', 'A2', 'A3', 'A4'] as SlotId[] },
    { side: 'opponent' as const, slots: OPP_SLOT_IDS as readonly OppSlotId[] },
  ];
  store.subscribe((s, prev) => {
    if (
      s.board === prev.board &&
      s.opponentBoard === prev.opponentBoard &&
      s.opponentCBoard === prev.opponentCBoard &&
      s.currentArmorBars === prev.currentArmorBars
    )
      return;
    let currentHp = s.currentHp;
    let currentArmorBars = s.currentArmorBars;
    let board = s.board;
    let opponentCBoard = s.opponentCBoard;
    let graveyard = s.graveyard;
    let opponentGraveyard = s.opponentGraveyard;
    let changed = false;
    const seen = new Set<CardId>();
    for (const { side, slots } of sides) {
      for (const slot of slots) {
        const id = side === 'player' ? s.board[slot as SlotId] : s.opponentBoard[slot as OppSlotId];
        if (!id) continue;
        seen.add(id);
        const bonus = slotEquipBonus(s, side, slot);
        const old = applied.get(id) ?? { hp: 0, bars: 0 };
        if (bonus.hp !== old.hp && currentHp[id] !== undefined) {
          const max = (side === 'player' ? effectiveStats(s, slot as SlotId) : opponentEffectiveStats(s, slot as OppSlotId)).hp.value;
          const cur = currentHp[id];
          const next = bonus.hp > old.hp ? cur + (bonus.hp - old.hp) : Math.min(cur, max);
          if (next !== cur) {
            currentHp = { ...currentHp, [id]: next };
            changed = true;
          }
        }
        if (bonus.armorBars !== old.bars && currentArmorBars[id] !== undefined) {
          const cur = currentArmorBars[id];
          const next =
            bonus.armorBars > old.bars ? cur + (bonus.armorBars - old.bars) : Math.min(cur, heroMaxBars(s, side, slot));
          if (next !== cur) {
            currentArmorBars = { ...currentArmorBars, [id]: next };
            changed = true;
          }
        }
        applied.set(id, { hp: bonus.hp, bars: bonus.armorBars });
        const equip = linkedEquipment(s, side, slot);
        if (!equip?.equipStats?.destroyOnBarLoss) continue;
        const bars = currentArmorBars[id] ?? heroMaxBars(s, side, slot);
        const key = `${equip.id}|${id}`;
        if (!attachBars.has(key)) attachBars.set(key, bars);
        if (bars < attachBars.get(key)!) {
          attachBars.delete(key);
          const col = slot[slot.length - 1];
          if (side === 'player') {
            board = { ...board, [`C${col}`]: null };
            graveyard = [...graveyard, equip.id];
          } else {
            opponentCBoard = { ...opponentCBoard, [`OC${col}`]: null };
            opponentGraveyard = [...opponentGraveyard, equip.id];
          }
          changed = true;
        }
      }
    }
    for (const id of [...applied.keys()]) if (!seen.has(id)) applied.delete(id);
    const linked = new Set([...Object.values(board), ...Object.values(opponentCBoard)]);
    for (const key of [...attachBars.keys()]) if (!linked.has(key.split('|')[0])) attachBars.delete(key);
    if (changed) store.setState({ currentHp, currentArmorBars, board, opponentCBoard, graveyard, opponentGraveyard });
  });
}

/** Unnerving Survival: once per turn, when it goes from its owner's Hand or
 *  Replen to the GY, it may Normal Set itself. The player is asked (yes/no);
 *  the CPU uses it on Normal/Hard. */
function trackUnnervingSurvival(store: StoreApi<GameStore>) {
  store.subscribe((s, prev) => {
    for (const side of ['player', 'opponent'] as const) {
      if (side === 'opponent' && (s.difficulty ?? 'easy') === 'easy') continue;
      const id = unnervingCandidate(prev, s, side);
      if (!id) continue;
      setTimeout(() => {
        const st = store.getState();
        if (st.winner || !unnervingSlot(st, side, id)) return;
        if (side === 'player') {
          if (st.abilityPrompt) return;
          const abilityIndex = (st.cardsById[id]?.abilities ?? []).findIndex((a) => /^Unnerving Survival:/i.test(a));
          store.setState({ abilityPrompt: { cardId: id, abilityIndex, abilityName: 'Unnerving Survival' } });
          return;
        }
        unnervingSet(store, 'opponent', id);
      }, 700);
    }
  });
}

/** Unconfirmed Kill: the first time it goes from its owner's Hand to the GY,
 *  it Normal Sets itself (mandatory, both sides). */
function trackUnconfirmedKill(store: StoreApi<GameStore>) {
  store.subscribe((s, prev) => {
    for (const side of ['player', 'opponent'] as const) {
      const id = unconfirmedKillCandidate(prev, s, side);
      if (!id) continue;
      store.setState({ wingmanUsed: { ...store.getState().wingmanUsed, [`uk:${id}`]: true } });
      setTimeout(() => {
        if (!store.getState().winner) unnervingSet(store, side, id, 'Unconfirmed Kill');
      }, 700);
    }
  });
}

/** Normal Set an Unnerving Survival Hero from its owner's GY. */
export function unnervingSet(store: StoreApi<GameStore>, side: 'player' | 'opponent', id: CardId, label = 'Unnerving Survival'): boolean {
  const st = store.getState();
  const slot = unnervingSlot(st, side, id);
  if (!slot) return false;
  const tag = unnervingTag(st.turn);
  const usedActivatedAbilities =
    label === 'Unnerving Survival'
      ? { ...st.usedActivatedAbilities, [id]: [...(st.usedActivatedAbilities[id] ?? []), tag] }
      : st.usedActivatedAbilities;
  const name = cardOf(st, side, id)?.name;
  if (side === 'player') {
    store.setState({
      graveyard: st.graveyard.filter((x) => x !== id),
      board: { ...st.board, [slot]: id },
      summon: { cardId: id, slotId: slot as SlotId },
      usedActivatedAbilities,
      notice: makeNotice(`${label} — ${name} is Normal Set from the GY (no tribute needed)`),
    });
    setTimeout(() => {
      if (store.getState().summon?.cardId === id) store.setState({ summon: null });
    }, SUMMON_SHOWCASE_MS);
    return true;
  }
  store.setState({
    opponentGraveyard: st.opponentGraveyard.filter((x) => x !== id),
    opponentBoard: { ...st.opponentBoard, [slot]: id },
    oppSummon: { cardId: id, slotId: slot as OppSlotId },
    usedActivatedAbilities,
    notice: makeNotice(`${label} — ${name} is Normal Set from the GY (no tribute needed)`),
  });
  setTimeout(() => {
    if (store.getState().oppSummon?.cardId === id) store.setState({ oppSummon: null });
  }, OPP_PLAY_SHOWCASE_MS);
  return true;
}

/** Wingman: the first time it reaches its owner's GY it returns to the Hand. */
function trackWingman(store: StoreApi<GameStore>) {
  store.subscribe((s, prev) => {
    for (const side of ['player', 'opponent'] as const) {
      const back = wingmanReturns(prev, s, side);
      if (!back.length) continue;
      // Let the GY glide land before it flies back to the Hand.
      setTimeout(() => {
        const st = store.getState();
        const gy = side === 'player' ? st.graveyard : st.opponentGraveyard;
        const ids = back.filter((id) => gy.includes(id));
        if (!ids.length) return;
        const wingmanUsed = { ...st.wingmanUsed };
        for (const id of ids) wingmanUsed[id] = true;
        const rest = gy.filter((id) => !ids.includes(id));
        store.setState(
          side === 'player'
            ? { graveyard: rest, hand: [...st.hand, ...ids], wingmanUsed, notice: makeNotice('Wingman returns to your Hand') }
            : {
                opponentGraveyard: rest,
                opponentHand: [...st.opponentHand, ...ids],
                wingmanUsed,
                notice: makeNotice("Wingman returns to the CPU's Hand"),
              },
        );
      }, 600);
    }
  });
}
/** Stamp the turn each card enters the CPU's GY (Alliance of Zero reads "last
 *  turn"); forget cards that leave it. */
function trackOppGraveyard(store: StoreApi<GameStore>) {
  store.subscribe((s, prev) => {
    // Scavenge The Dead: count enemy Heroes the active side sends field -> GY.
    const down = s.activePlayer === prev.activePlayer ? enemyHeroesDowned(prev, s) : 0;
    if (down) store.setState({ enemyDownThisTurn: store.getState().enemyDownThisTurn + down });
    if (down) {
      const td = targetDesignationMill(store.getState(), s.activePlayer === 'opponent' ? 'opponent' : 'player');
      if (td) store.setState({ ...td.patch, notice: makeNotice(td.notice) });
    }
    const stamp = (gy: CardId[], prevGy: CardId[], turns: Record<CardId, number> | undefined) => {
      if (gy === prevGy) return null;
      const before = new Set(prevGy);
      const inGy = new Set(gy);
      const next: Record<CardId, number> = {};
      let changed = false;
      for (const [id, turn] of Object.entries(turns ?? {})) {
        if (inGy.has(id)) next[id] = turn;
        else changed = true;
      }
      for (const id of gy) {
        if (!before.has(id)) {
          next[id] = s.turn;
          changed = true;
        }
      }
      return changed ? next : null;
    };
    const opp = stamp(s.opponentGraveyard, prev.opponentGraveyard, s.oppGySentTurn);
    const mine = stamp(s.graveyard, prev.graveyard, s.playerGySentTurn);
    if (opp || mine) {
      store.setState({ ...(opp ? { oppGySentTurn: opp } : {}), ...(mine ? { playerGySentTurn: mine } : {}) });
    }
  });
}
