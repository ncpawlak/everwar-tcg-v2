import { useGameStore } from '../state/useGameStore';
import { otherDeck, PLAYABLE_DECKS } from '../state/cardData';
import type { DeckId, Difficulty } from '../state/types';
import { useScreenStore } from '../app/screenStore';
import { ConfigureScreen } from './ConfigureScreen';
import {
  BACK_BUTTON_STYLE,
  BACKDROP_STYLE,
  MENU_BUTTON_STYLE,
  OPTION_STYLE,
  PANEL_STYLE,
  SUB_STYLE,
  TITLE_STYLE,
} from './menuStyles';

const OPTIONS: { id: Difficulty; label: string; blurb: string }[] = [
  { id: 'easy', label: 'Easy', blurb: 'One card of each type per turn. Random attacks. Never mulligans.' },
  {
    id: 'normal',
    label: 'Normal',
    blurb: 'Fills its field, tribute Sets, equips its best Heroes, casts its Ability cards, and goes for kills.',
  },
  {
    id: 'hard',
    label: 'Hard',
    blurb: 'Normal, plus focus fire on high-level Heroes, Weapons that let fresh Heroes attack, sharper trades and mulligans.',
  },
];

/** Pre-game screens: the Start menu routes to Play (deck → difficulty, then
 *  the match) or Configure. Hidden once a match has started. */
export function StartScreen() {
  const difficulty = useGameStore((s) => s.difficulty);
  const screen = useScreenStore((s) => s.screen);
  if (difficulty) return null;
  switch (screen) {
    case 'menu':
      return <StartMenu />;
    case 'configure':
      return <ConfigureScreen />;
    case 'play':
      return <PlaySetup />;
  }
}

function StartMenu() {
  const goTo = useScreenStore((s) => s.goTo);
  return (
    <div data-ui-overlay style={BACKDROP_STYLE}>
      <div style={PANEL_STYLE}>
        <div style={TITLE_STYLE}>EVERWAR</div>
        <div style={SUB_STYLE}>A trading-card war</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button type="button" onClick={() => goTo('play')} style={MENU_BUTTON_STYLE}>
            Play
          </button>
          <button type="button" onClick={() => goTo('configure')} style={MENU_BUTTON_STYLE}>
            Configure
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pick your deck (the CPU plays the other), then the CPU difficulty. The
 *  opening deal waits on both. */
function PlaySetup() {
  const deckId = useGameStore((s) => s.playerDeckId);
  const choose = useGameStore((s) => s.chooseDifficulty);
  const chooseDeck = useGameStore((s) => s.chooseDeck);
  const goTo = useScreenStore((s) => s.goTo);
  if (!deckId) {
    return (
      <div data-ui-overlay style={BACKDROP_STYLE}>
        <div style={PANEL_STYLE}>
          <div style={TITLE_STYLE}>EVERWAR</div>
          <div style={SUB_STYLE}>Choose your deck — the opponent plays the other</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(Object.keys(PLAYABLE_DECKS) as DeckId[]).map((id) => {
              const d = PLAYABLE_DECKS[id];
              return (
                <button key={id} type="button" onClick={() => chooseDeck(id)} style={OPTION_STYLE}>
                  <span style={{ fontSize: 16, fontWeight: 800, color: '#ffd66b' }}>
                    {d.name} <span style={{ fontSize: 12, fontWeight: 600, color: '#8b95a3' }}>· {d.allegiance}</span>
                  </span>
                  <span style={{ fontSize: 12, color: '#aab4c0', marginTop: 3 }}>{d.blurb}</span>
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <button type="button" onClick={() => goTo('menu')} style={BACK_BUTTON_STYLE}>
              ← Back
            </button>
          </div>
        </div>
      </div>
    );
  }
  const mine = PLAYABLE_DECKS[deckId];
  const theirs = PLAYABLE_DECKS[otherDeck(deckId)];
  return (
    <div data-ui-overlay style={BACKDROP_STYLE}>
      <div style={PANEL_STYLE}>
        <div style={TITLE_STYLE}>EVERWAR</div>
        <div style={SUB_STYLE}>
          {mine.name} vs {theirs.name} — choose opponent difficulty
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {OPTIONS.map((o) => (
            <button key={o.id} type="button" onClick={() => choose(o.id)} style={OPTION_STYLE}>
              <span style={{ fontSize: 16, fontWeight: 800, color: '#ffd66b' }}>{o.label}</span>
              <span style={{ fontSize: 12, color: '#aab4c0', marginTop: 3 }}>{o.blurb}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
