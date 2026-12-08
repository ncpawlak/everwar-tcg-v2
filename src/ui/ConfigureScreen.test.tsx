import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ConfigureScreen } from './ConfigureScreen';
import { emptyStore } from '../catalog/catalog';
import { CARD_STORE_LOCAL_KEY } from '../catalog/cardStorePersistence';
import { useCatalogStore } from '../catalog/useCatalogStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

function button(label: string, scope: ParentNode = host): HTMLButtonElement {
  const found = [...scope.querySelectorAll('button')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);
  if (!found) throw new Error(`no "${label}" button`);
  return found;
}

function click(el: HTMLElement) {
  act(() => el.click());
}

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]');
const field = (label: string) => {
  const l = [...dialog()!.querySelectorAll('label')].find((x) => x.textContent?.startsWith(label))!;
  return (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input,textarea')) as HTMLInputElement;
};
const rowNames = () => [...host.querySelectorAll('tbody tr[data-card-id] td:nth-child(2)')].map((td) => td.textContent);

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no dev server'); }));
  useCatalogStore.setState({ store: emptyStore(), backend: null, status: 'idle', saving: false, warning: null });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<ConfigureScreen />));
  await flush();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('ConfigureScreen', () => {
  it('lists every card in sheet columns and filters/searches them', () => {
    expect(host.querySelectorAll('tbody tr[data-card-id]')).toHaveLength(99);
    const headers = [...host.querySelectorAll('th')].map((th) => th.textContent);
    for (const h of ['Name', 'Species', 'Armor Bars', 'Commander', 'Ability 1', 'Ability 3']) {
      expect(headers.some((x) => x?.startsWith(h))).toBe(true);
    }
    type(host.querySelector<HTMLInputElement>('[aria-label="Search cards"]')!, 'gladiator');
    expect(rowNames()).toEqual(['Gladiator']);
    expect(host.textContent).toContain('Saved in this browser only');
  });

  it('shows a card preview when a row is clicked', () => {
    click(host.querySelector<HTMLElement>('tr[data-card-id="builtin:hero:gladiator"] td:nth-child(2)')!);
    const preview = host.querySelector('[data-testid="card-preview"]')!;
    expect(preview.textContent).toContain('Gladiator');
    expect(preview.textContent).toContain('Domination:');
  });

  it('creates a custom card with auto-fill and marks it not playable', async () => {
    click(button('+ New Card'));
    expect(dialog()).not.toBeNull();
    type(field('Name'), 'Test Ranger');

    const allegiance = field('Allegiance');
    act(() => allegiance.focus());
    type(allegiance, 'coa');
    const options = [...dialog()!.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    expect(options[0]).toBe('Coalition');
    click(dialog()!.querySelector<HTMLElement>('[role="option"]')!);
    expect(field('Allegiance').value).toBe('Coalition');

    // Required SubType still missing → save is blocked.
    click(button('Create card', dialog()!));
    expect(dialog()).not.toBeNull();
    expect(dialog()!.textContent).toContain('SubType is required');

    type(field('SubType'), 'Recon');
    click(button('Create card', dialog()!));
    await flush();
    expect(dialog()).toBeNull();
    const row = [...host.querySelectorAll('tbody tr[data-card-id^="custom:"]')];
    expect(row).toHaveLength(1);
    expect(row[0].textContent).toContain('Custom · not playable');
    expect(JSON.parse(localStorage.getItem(CARD_STORE_LOCAL_KEY)!).custom[0].name).toBe('Test Ranger');
  });

  it('only enables weapon class for Weapon equipment', () => {
    click(button('+ New Card'));
    click(button('Equipment', dialog()!));
    expect(field('Weapon class').disabled).toBe(true);
    type(field('SubType'), 'Weapon');
    expect(field('Weapon class').disabled).toBe(false);
    type(field('Weapon class'), 'Rifle');
    type(field('SubType'), 'Armor');
    expect(field('Weapon class').value).toBe('');
  });

  it('edits a built-in as a pending change, prefilled, without touching the live card', async () => {
    click(button('Edit Gladiator'));
    expect(field('Name').value).toBe('Gladiator');
    expect(dialog()!.textContent).toContain('NOT applied to games');
    type(field('HP'), '250');
    click(button('Save changes', dialog()!));
    await flush();
    const row = host.querySelector('tr[data-card-id="builtin:hero:gladiator"]')!;
    expect(row.textContent).toContain('Edited · pending');
    expect(row.textContent).toContain('250');
    expect(host.textContent).toContain('Only cards marked “In game” are used in matches');

    click(button('Revert Gladiator'));
    await flush();
    expect(host.querySelector('tr[data-card-id="builtin:hero:gladiator"]')!.textContent).toContain('In game');
  });

  it('deletes custom cards after an inline confirm', async () => {
    click(button('+ New Card'));
    click(button('Ability', dialog()!));
    type(field('Name'), 'Zap');
    type(field('Timing'), 'Main');
    type(dialog()!.querySelector<HTMLTextAreaElement>('[aria-label="Ability text"]')!, 'Deal 10 damage.');
    click(button('Create card', dialog()!));
    await flush();
    click(button('Delete Zap'));
    click(button('Yes'));
    await flush();
    expect(host.querySelectorAll('tbody tr[data-card-id^="custom:"]')).toHaveLength(0);
  });
});
