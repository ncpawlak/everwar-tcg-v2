import { useScreenStore } from '../app/screenStore';
import { BACK_BUTTON_STYLE, BACKDROP_STYLE, PANEL_STYLE, SUB_STYLE, TITLE_STYLE } from './menuStyles';

/** Configure screen (placeholder). Back returns to the Start menu. */
export function ConfigureScreen() {
  const goTo = useScreenStore((s) => s.goTo);
  return (
    <div data-ui-overlay style={BACKDROP_STYLE}>
      <div style={PANEL_STYLE}>
        <div style={TITLE_STYLE}>CONFIGURE</div>
        <div style={SUB_STYLE}>Card catalog and card builder coming soon.</div>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <button type="button" onClick={() => goTo('menu')} style={BACK_BUTTON_STYLE}>
            ← Back
          </button>
        </div>
      </div>
    </div>
  );
}
