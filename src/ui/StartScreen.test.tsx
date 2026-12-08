import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StartScreen } from './StartScreen';
import { useScreenStore } from '../app/screenStore';
import { gameStore } from '../state/useGameStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  if (!found) throw new Error(`no "${label}" button in: ${host.textContent}`);
  return found;
}

function click(label: string) {
  act(() => button(label).click());
}

beforeEach(() => {
  gameStore.getState().reset();
  useScreenStore.setState({ screen: 'menu' });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<StartScreen />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('StartScreen', () => {
  it('opens on the Start menu with Play and Configure', () => {
    expect(button('Play')).toBeTruthy();
    expect(button('Configure')).toBeTruthy();
    expect(host.textContent).not.toContain('Choose your deck');
  });

  it('Play leads to deck then difficulty selection and starts the match', () => {
    click('Play');
    expect(host.textContent).toContain('Choose your deck');
    const firstDeck = host.querySelector('button')!;
    act(() => firstDeck.click());
    expect(gameStore.getState().playerDeckId).not.toBeNull();
    expect(host.textContent).toContain('choose opponent difficulty');
    click('Normal');
    expect(gameStore.getState().difficulty).toBe('normal');
    expect(host.innerHTML).toBe('');
  });

  it('Back from deck selection returns to the Start menu', () => {
    click('Play');
    click('Back');
    expect(button('Configure')).toBeTruthy();
  });

  it('Configure opens its own screen and Back returns to the menu', () => {
    click('Configure');
    expect(host.textContent).toContain('CONFIGURE');
    expect(gameStore.getState().playerDeckId).toBeNull();
    click('Back');
    expect(button('Play')).toBeTruthy();
  });
});
