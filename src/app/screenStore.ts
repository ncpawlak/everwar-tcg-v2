import { create } from 'zustand';

/**
 * Pre-game screen routing. `menu` is the Start menu; `play` is the deck →
 * difficulty flow that leads into a match; `configure` is the Configure screen.
 * Add new screens to the union and route them in `StartScreen`.
 */
export type Screen = 'menu' | 'play' | 'configure';

export interface ScreenState {
  screen: Screen;
  goTo: (screen: Screen) => void;
}

export const useScreenStore = create<ScreenState>((set) => ({
  screen: 'menu',
  goTo: (screen) => set({ screen }),
}));
