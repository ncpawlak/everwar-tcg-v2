import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { filterSuggestions } from '../../catalog/catalog';
import { BORDER, ERROR_TEXT_STYLE, GOLD, INPUT_STYLE, LABEL_STYLE, MUTED, TEXT } from './configureStyles';

interface ComboFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Existing values offered in the dropdown and as type-ahead completions. */
  options: readonly string[];
  error?: string;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Free-text input with a dropdown of existing values. Typing filters the list
 * (prefix matches first); ▾ shows every option; ↑/↓ + Enter or a click picks
 * one; anything else typed is kept as a new value. On blur, a case-insensitive
 * match snaps to the existing spelling so "coalition" saves as "Coalition".
 */
export function ComboField({ label, value, onChange, options, error, placeholder, disabled }: ComboFieldProps) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [active, setActive] = useState(-1);

  const matches = useMemo(
    () => (showAll ? [...options] : filterSuggestions(options, value)),
    [options, value, showAll],
  );
  const known = options.some((o) => o.toLowerCase() === value.trim().toLowerCase());
  const visible = open && !disabled && matches.length > 0;

  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && visible && active >= 0) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === 'Escape' && visible) {
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Tab' && visible && value.trim() && matches.length > 0 && active < 0) {
      // Tab accepts the top completion while typing.
      const top = matches[0];
      if (top.toLowerCase().startsWith(value.trim().toLowerCase())) pick(top);
    }
  };

  const onBlur = () => {
    setOpen(false);
    setActive(-1);
    const exact = options.find((o) => o.toLowerCase() === value.trim().toLowerCase());
    if (exact && exact !== value) onChange(exact);
  };

  return (
    <div style={{ position: 'relative' }}>
      <label htmlFor={id} style={LABEL_STYLE}>
        {label}
      </label>
      <div style={{ display: 'flex', gap: 4, position: 'relative' }}>
        <input
          id={id}
          role="combobox"
          aria-expanded={visible}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={!!error}
          autoComplete="off"
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          style={{ ...INPUT_STYLE, ...(error ? { borderColor: '#a33' } : {}), opacity: disabled ? 0.5 : 1 }}
          onChange={(e) => {
            onChange(e.target.value);
            setShowAll(false);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Show all ${label} values`}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setShowAll(true);
            setOpen((o) => !o || !showAll);
          }}
          style={{ ...INPUT_STYLE, width: 30, padding: 0, cursor: 'pointer', color: MUTED }}
        >
          ▾
        </button>
        {visible && (
        <ul
          id={listId}
          role="listbox"
          style={{
            position: 'absolute',
            zIndex: 5,
            left: 0,
            right: 34,
            top: '100%',
            margin: '2px 0 0',
            padding: 4,
            listStyle: 'none',
            maxHeight: 180,
            overflowY: 'auto',
            background: '#161b22',
            border: `1px solid ${BORDER}`,
            borderRadius: 6,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          }}
        >
          {matches.map((m, i) => (
            <li
              key={m}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(m)}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: '5px 8px',
                borderRadius: 4,
                cursor: 'pointer',
                color: m === value ? GOLD : TEXT,
                background: i === active ? 'rgba(255,176,32,0.12)' : 'transparent',
              }}
            >
              {m}
            </li>
          ))}
        </ul>
        )}
      </div>
      {error ? (
        <div style={ERROR_TEXT_STYLE}>{error}</div>
      ) : value.trim() && !known ? (
        <div style={{ color: MUTED, fontSize: 11, marginTop: 3 }}>New value</div>
      ) : null}
    </div>
  );
}
