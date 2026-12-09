import { afterEach, describe, expect, it, vi } from 'vitest';
import { planAttacks, planTribute, shouldMulligan } from './opponentAI';
import { createGameStore, OPP_EFFECT_STEP_MS, OPP_MAIN_DURATION_MS, OPP_PHASE_STEP_MS, OPP_PLAY_GAP_MS, OPP_PLAY_SHOWCASE_MS, OPP_PLAY_STEP_MS, SHUFFLE_SPREAD_MS, OPENING_SHUFFLES, OPENING_SHUFFLE_GAP_MS, COIN_FLIP_SPIN_MS, COIN_FLIP_RESULT_MS } from '../state/gameStore';
import { createInitialState, OPENING_HAND_SIZE } from '../state/cardData';
import { requiresTribute } from '../board/slotRules';
import type { Card, GameState } from '../state/types';
import { MULTI_DRAW_STAGGER_MS } from '../animation/motionConfig';

const oppFind = (s: GameState, pred: (c: Card) => boolean, skip: string[] = []) =>
  Object.values(s.opponentCards).find((c) => pred(c) && !skip.includes(c.id))!;

afterEach(() => {
  vi.useRealTimers();
});

describe('planAttacks', () => {
  const targets = [
    { slot: 'A1' as const, hp: 40, bars: 0, level: 1 },
    { slot: 'A2' as const, hp: 8, bars: 0, level: 2 },
  ];

  it('Normal goes for a Hero it can finish', () => {
    const out = planAttacks({ attackers: [{ slot: 'O1', dmg: 10 }], targets, forced: null, difficulty: 'normal' });
    expect(out.O1).toBe('A2');
  });

  it('Hard focuses fire: after a kill, the next attacker moves on', () => {
    const out = planAttacks({
      attackers: [
        { slot: 'O1', dmg: 10 },
        { slot: 'O2', dmg: 30 },
      ],
      targets: [
        { slot: 'A1', hp: 30, bars: 0, level: 3 },
        { slot: 'A2', hp: 8, bars: 0, level: 1 },
      ],
      forced: null,
      difficulty: 'hard',
    });
    // The 30-DMG hitter takes the level-3 kill; the 10-DMG one finishes the level-1.
    expect(out.O2).toBe('A1');
    expect(out.O1).toBe('A2');
  });

  it('counts a Miss DMG roll as a kill chance: a reliable grazer finishes a low-HP Hero', () => {
    // 50/50 at ACC 50 kills a 50-HP Hero on any roll but a fumble; a 100/0 sniper only on a hit.
    const targets2 = [
      { slot: 'A1' as const, hp: 50, bars: 0, level: 1 },
      { slot: 'A2' as const, hp: 100, bars: 0, level: 1 },
    ];
    const grazer = planAttacks({ attackers: [{ slot: 'O1', dmg: 50, missDmg: 50, acc: 50 }], targets: targets2, forced: null, difficulty: 'normal' });
    expect(grazer.O1).toBe('A1');
  });

  it('Hard weights a kill by its chance and sends the higher expected damage first', () => {
    const out = planAttacks({
      attackers: [
        { slot: 'O1', dmg: 100, missDmg: 0, acc: 30 }, // expected 30
        { slot: 'O2', dmg: 60, missDmg: 30, acc: 80 }, // expected ~51
      ],
      targets: [
        { slot: 'A1', hp: 60, bars: 0, level: 2 },
        { slot: 'A2', hp: 100, bars: 0, level: 3 },
      ],
      forced: null,
      difficulty: 'hard',
    });
    // O2 picks first and takes the likely kill; the 30% sniper then follows up on the
    // Hero expected to be left on ~9 HP rather than gambling on the 100-HP one.
    expect(out.O2).toBe('A1');
    expect(out.O1).toBe('A1');
  });

  it('a forced target (Iron Wall) overrides every difficulty', () => {
    const out = planAttacks({ attackers: [{ slot: 'O1', dmg: 10 }], targets, forced: 'A1', difficulty: 'hard' });
    expect(out.O1).toBe('A1');
  });
});

describe('shouldMulligan', () => {
  it('Easy never mulligans; Normal does with no free Hero in hand', () => {
    const s = createInitialState();
    const noHeroes = Object.values(s.opponentCards)
      .filter((c) => c.type !== 'A')
      .slice(0, 5)
      .map((c) => c.id);
    expect(shouldMulligan(noHeroes, s.opponentCards, 'easy')).toBe(false);
    expect(shouldMulligan(noHeroes, s.opponentCards, 'normal')).toBe(true);
  });
});

describe('mulligan + difficulty flow', () => {
  it('chooseDifficulty locks in the first pick', () => {
    const store = createGameStore(createInitialState());
    store.getState().chooseDifficulty('hard');
    store.getState().chooseDifficulty('easy');
    expect(store.getState().difficulty).toBe('hard');
  });

  it('chooseDeck gives the player the picked deck and the CPU the other, first pick only', () => {
    const store = createGameStore(createInitialState());
    store.getState().chooseDeck('zero-hour');
    store.getState().chooseDeck('echo-overwatch');
    const s = store.getState();
    expect(s.playerDeckId).toBe('zero-hour');
    const names = (ids: string[], cards: Record<string, { name: string }>) => new Set(ids.map((id) => cards[id].name));
    expect(names(s.deck, s.cardsById)).toContain('Shield of Zero');
    expect(names(s.deck, s.cardsById)).not.toContain('Echo 1: Hill');
    expect(names([...s.opponentDeck, ...s.opponentHand], s.opponentCards)).toContain('Echo 1: Hill');
    expect(s.deck).toHaveLength(40);
    expect(s.opponentDeck.length + s.opponentHand.length).toBe(40);
  });

  it('mulligan shuffles the hand back, redraws 5, then starts turn 1 — only once', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const hand = base.deck.slice(-OPENING_HAND_SIZE);
    const store = createGameStore({ ...base, deck: base.deck.slice(0, -OPENING_HAND_SIZE), hand, difficulty: 'easy' });
    const total = base.deck.length;
    store.getState().offerMulligan();
    expect(store.getState().mulligan).toBe('offer');
    store.getState().resolveMulligan(true);
    expect(store.getState().hand).toEqual([]);
    expect(store.getState().deck.length).toBe(total);
    vi.advanceTimersByTime(SHUFFLE_SPREAD_MS + 250 + OPENING_HAND_SIZE * MULTI_DRAW_STAGGER_MS + 750);
    expect(store.getState().coinFlip).not.toBeNull();
    vi.advanceTimersByTime(COIN_FLIP_SPIN_MS + COIN_FLIP_RESULT_MS);
    const s = store.getState();
    expect(s.mulligan).toBe('done');
    expect(s.coinFlip).toBeNull();
    expect(s.phaseAnnounce).toBeGreaterThan(0);
    expect(s.hand.length).toBeGreaterThanOrEqual(OPENING_HAND_SIZE);
    // A second mulligan is refused.
    store.getState().offerMulligan();
    expect(store.getState().mulligan).toBe('done');
  });

  it('Keep flips the coin; winning it starts the player on turn 1 Draw', () => {
    vi.useFakeTimers();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const store = createGameStore({ ...createInitialState(), difficulty: 'normal' });
    store.getState().offerMulligan();
    store.getState().resolveMulligan(false);
    expect(store.getState().coinFlip).toEqual({ winner: 'player', landed: false });
    expect(store.getState().phaseAnnounce).toBe(0);
    vi.advanceTimersByTime(COIN_FLIP_SPIN_MS);
    expect(store.getState().coinFlip).toEqual({ winner: 'player', landed: true });
    vi.advanceTimersByTime(COIN_FLIP_RESULT_MS);
    const s = store.getState();
    expect(s.coinFlip).toBeNull();
    expect(s).toMatchObject({ phase: 'draw', activePlayer: 'player', turn: 1 });
    rand.mockRestore();
    vi.useRealTimers();
  });

  it('when the CPU wins the flip it takes turn 1, with no Battle, then hands turn 2 over', () => {
    vi.useFakeTimers();
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const store = createGameStore({ ...createInitialState(), difficulty: 'easy' });
    store.getState().offerMulligan();
    store.getState().resolveMulligan(false);
    rand.mockRestore();
    vi.advanceTimersByTime(COIN_FLIP_SPIN_MS + COIN_FLIP_RESULT_MS);
    expect(store.getState()).toMatchObject({ activePlayer: 'opponent', turn: 1 });
    const phases = new Set<string>();
    const unsub = store.subscribe((s) => {
      if (s.activePlayer === 'opponent') phases.add(s.phase);
    });
    for (let t = 0; t < 60_000 && store.getState().activePlayer === 'opponent'; t += 100) vi.advanceTimersByTime(100);
    unsub();
    expect(phases.has('battle')).toBe(false);
    expect(store.getState()).toMatchObject({ activePlayer: 'player', turn: 2 });
    expect(store.getState().points).toEqual({ player: 0, opponent: 0 });
    vi.useRealTimers();
  });

  it('nothing is dealt until deck and difficulty are picked; then both Decks shuffle, both draw 5, then the mulligan', () => {
    vi.useFakeTimers();
    const store = createGameStore(createInitialState());
    store.getState().chooseDeck('echo-overwatch');
    expect(store.getState().hand).toEqual([]);
    expect(store.getState().opponentHand).toEqual([]);
    vi.advanceTimersByTime(5000);
    expect(store.getState().hand).toEqual([]);
    store.getState().chooseDifficulty('normal');
    let riffles = 0;
    const unsub = store.subscribe((s, prev) => {
      if (s.deckSpread && !prev.deckSpread) {
        expect(s.opponentDeckSpread).toBe(true);
        expect(s.hand).toEqual([]);
        riffles++;
      }
    });
    vi.advanceTimersByTime(OPENING_SHUFFLES * (SHUFFLE_SPREAD_MS + OPENING_SHUFFLE_GAP_MS));
    expect(riffles).toBe(OPENING_SHUFFLES);
    expect(store.getState().hand).toEqual([]);
    vi.advanceTimersByTime(OPENING_SHUFFLE_GAP_MS + OPENING_HAND_SIZE * 400 + 500);
    unsub();
    const s = store.getState();
    expect(s.hand).toHaveLength(OPENING_HAND_SIZE);
    expect(s.opponentHand).toHaveLength(OPENING_HAND_SIZE);
    expect(s.deck.length + s.hand.length).toBe(40);
    expect(s.opponentDeck.length + s.opponentHand.length).toBe(40);
    expect(s.mulligan).toBe('offer');
    expect(s.phaseAnnounce).toBe(0);
    vi.useRealTimers();
  });
});

describe('CPU turn by difficulty', () => {
  /** Hand the turn to the CPU from the player's End phase. */
  const startCpuTurn = (state: Partial<GameState>) => {
    const base = createInitialState();
    const store = createGameStore({
      ...base,
      phase: 'end',
      activePlayer: 'player',
      turn: 2,
      opponentDeck: [],
      ...state,
    });
    store.getState().advancePhase();
    return store;
  };

  const freeHeroes = (s: GameState, n: number) => {
    const out: string[] = [];
    const names = new Set<string>();
    for (const c of Object.values(s.opponentCards)) {
      if (c.type === 'A' && !requiresTribute(c) && !names.has(c.name)) {
        out.push(c.id);
        names.add(c.name);
      }
      if (out.length === n) break;
    }
    return out;
  };

  it('Normal fills multiple columns in one turn (Easy sets just one Hero)', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const hand = freeHeroes(base, 3);
    const normal = startCpuTurn({ opponentHand: hand, difficulty: 'normal' });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + 3 * OPP_PLAY_STEP_MS + 100);
    expect(Object.values(normal.getState().opponentBoard).filter(Boolean).length).toBe(3);

    const easy = startCpuTurn({ opponentHand: hand, difficulty: 'easy' });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + 3 * OPP_PLAY_STEP_MS + 100);
    expect(Object.values(easy.getState().opponentBoard).filter(Boolean).length).toBe(1);
  });

  it('Supply Disruption: a Normal Set Field Hacker sends a player Hand card to Replen', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const hacker = oppFind(base, (c) => c.name === 'Field Hacker');
    const handCard = base.deck[0];
    const store = startCpuTurn({
      difficulty: 'easy',
      opponentHand: [hacker.id],
      hand: [handCard],
      deck: base.deck.slice(1),
    });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + 2 * OPP_PLAY_STEP_MS + 2 * OPP_EFFECT_STEP_MS);
    const s = store.getState();
    expect(Object.values(s.opponentBoard)).toContain(hacker.id);
    expect(s.hand).not.toContain(handCard);
    expect(s.replen).toContain(handCard);
  });

  it('Normal uses Wasteland Deadeye: discard 1 for +30 ACC this turn', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const roma = oppFind(base, (c) => c.name === 'Roma, Jackal Sharpshooter');
    const gun = oppFind(base, (c) => c.subType === 'Weapon');
    const spare = Object.values(base.opponentCards)
      .filter((c) => c.type === 'B' && c.id !== roma.id && c.timing !== 'Battle')
      .slice(0, 3)
      .map((c) => c.id);
    const store = startCpuTurn({
      difficulty: 'normal',
      opponentHand: spare,
      opponentBoard: { ...base.opponentBoard, O1: roma.id },
      opponentCBoard: { ...base.opponentCBoard, OC1: gun.id },
    });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + 4 * OPP_PLAY_STEP_MS + 3 * OPP_EFFECT_STEP_MS);
    const s = store.getState();
    expect(s.usedActivatedAbilities[roma.id]).toContain('Wasteland Deadeye');
    expect(s.oppTurnStatBuffs[roma.id]?.acc).toBe(30);
  });

  it('Normal tribute Sets a level-3 Hero, sending the materials to Replen', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const big = oppFind(base, (c) => c.type === 'A' && c.level === 3 && !c.commander && requiresTribute(c));
    const l1 = oppFind(base, (c) => c.type === 'A' && c.level === 1 && !requiresTribute(c));
    const l2 = oppFind(base, (c) => c.type === 'A' && c.level === 2 && !requiresTribute(c));
    const store = startCpuTurn({
      difficulty: 'normal',
      opponentHand: [big.id],
      opponentBoard: { ...base.opponentBoard, O1: l1.id, O2: l2.id, O3: null, O4: null },
    });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_STEP_MS);
    const s = store.getState();
    expect(Object.values(s.opponentBoard)).toContain(big.id);
    expect(s.opponentReplen).toEqual(expect.arrayContaining([l1.id, l2.id]));
  });

  it('planTribute never uses Heroes Set this turn as materials', () => {
    const base = createInitialState();
    const big = oppFind(base, (c) => c.type === 'A' && c.level === 3 && !c.commander && requiresTribute(c));
    const l1 = oppFind(base, (c) => c.type === 'A' && c.level === 1 && !requiresTribute(c));
    const l2 = oppFind(base, (c) => c.type === 'A' && c.level === 2 && !requiresTribute(c));
    const s: GameState = {
      ...base,
      turn: 4,
      opponentHand: [big.id],
      opponentBoard: { ...base.opponentBoard, O1: l1.id, O2: l2.id, O3: null, O4: null },
    };
    expect(planTribute(s, 'normal')).toMatchObject({ cardId: big.id });
    expect(planTribute({ ...s, heroSetTurn: { [l1.id]: 4 } }, 'normal')).toBeNull();
    expect(planTribute({ ...s, heroSetTurn: { [l1.id]: 3, [l2.id]: 3 } }, 'normal')).toMatchObject({ cardId: big.id });
  });

  it('a tribute Set keeps the best material Equipment on the new Hero', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const big = oppFind(base, (c) => c.type === 'A' && c.level === 3 && !c.commander && requiresTribute(c));
    const l1 = oppFind(base, (c) => c.type === 'A' && c.level === 1 && !requiresTribute(c));
    const l2 = oppFind(base, (c) => c.type === 'A' && c.level === 2 && !requiresTribute(c));
    const eq = oppFind(base, (c) => c.type === 'C' && c.subType === 'Weapon');
    const store = startCpuTurn({
      difficulty: 'normal',
      opponentHand: [big.id],
      opponentBoard: { ...base.opponentBoard, O1: l1.id, O2: l2.id, O3: null, O4: null },
      opponentCBoard: { ...base.opponentCBoard, OC1: eq.id },
    });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_STEP_MS);
    const s = store.getState();
    const slot = (Object.keys(s.opponentBoard) as (keyof typeof s.opponentBoard)[]).find((k) => s.opponentBoard[k] === big.id)!;
    expect(s.opponentCBoard[`OC${slot[1]}` as keyof typeof s.opponentCBoard]).toBe(eq.id);
    expect(s.opponentReplen).not.toContain(eq.id);
  });

  it('a spell resolves step by step and the next play waits for it to settle', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const tc = oppFind(base, (c) => c.name === 'Team Contingency');
    const [fodder] = freeHeroes(base, 1);
    const allegiance = base.opponentCards[fodder].allegiance;
    const found = oppFind(
      base,
      (c) => c.type === 'A' && !requiresTribute(c) && c.allegiance === allegiance && c.name !== base.opponentCards[fodder].name,
    );
    // Battle-timed Abilities (with no targets) pad the deck so the Draw phase
    // can't pull the target and the search can't match them.
    const fillers = Object.values(base.opponentCards)
      .filter((c) => c.type === 'B' && (c.timing ?? '').toLowerCase() === 'battle')
      .slice(0, 8)
      .map((c) => c.id);
    const store = startCpuTurn({ difficulty: 'normal', opponentHand: [tc.id, fodder], opponentDeck: [found.id, ...fillers] });

    // Showcase lands: the cost is paid, nothing searched yet.
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_PLAY_SHOWCASE_MS + 10);
    const deck = store.getState().opponentDeck;
    const filler = { id: deck[deck.length - 1] };
    expect(store.getState().opponentGraveyard).toContain(fodder);
    expect(store.getState().opponentHand).not.toContain(found.id);
    // Next step: the search adds the Hero to hand, and the CPU hasn't jumped ahead.
    vi.advanceTimersByTime(OPP_EFFECT_STEP_MS);
    expect(store.getState().opponentHand).toContain(found.id);
    expect(store.getState().opponentDeck).toContain(filler.id);
    // Next step: disturb. Still nothing Set while the effect plays out.
    vi.advanceTimersByTime(OPP_EFFECT_STEP_MS);
    expect(store.getState().opponentReplen).toContain(filler.id);
    expect(Object.values(store.getState().opponentBoard).filter(Boolean)).toEqual([]);
    // Once the last step settles, the searched Hero is Set.
    vi.advanceTimersByTime(OPP_EFFECT_STEP_MS + OPP_PLAY_GAP_MS + 10);
    expect(Object.values(store.getState().opponentBoard)).toContain(found.id);
  });

  it('Disarm destroys a player Weapon during the CPU Battle phase', () => {
    vi.useFakeTimers();
    const base = createInitialState();
    const disarm = oppFind(base, (c) => c.name === 'Disarm');
    const hero = Object.values(base.cardsById).find((c) => c.type === 'A')!;
    const weapon = Object.values(base.cardsById).find((c) => c.type === 'C' && c.subType === 'Weapon')!;
    const store = startCpuTurn({
      difficulty: 'normal',
      opponentHand: [disarm.id],
      board: { ...base.board, A1: hero.id, C1: weapon.id },
    });
    vi.advanceTimersByTime(OPP_PHASE_STEP_MS + OPP_MAIN_DURATION_MS + OPP_PLAY_SHOWCASE_MS + 100);
    const s = store.getState();
    expect(s.board.C1).toBeNull();
    expect(s.graveyard).toContain(weapon.id);
    expect(s.board.A1).toBe(hero.id);
  });
});
