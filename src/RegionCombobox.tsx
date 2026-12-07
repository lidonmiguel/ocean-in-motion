import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  formatTemperature,
  type TemperatureRecord
} from './data/seaTemperatures';

type Region = { id: string; name: string };

function normalizeSearch(value: string) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLocaleLowerCase('en')
    .trim();
}

/**
 * One field to find and choose a region (WAI-ARIA combobox with a listbox).
 * Clicking opens every region; typing filters by name. The selected region is
 * marked in the list, and the active option follows the arrow keys.
 */
export function RegionCombobox({
  label,
  regions,
  values,
  selectedId,
  onSelect
}: {
  label: string;
  regions: Region[];
  values: Map<string, TemperatureRecord>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const base = useId();
  const inputId = `${base}-input`;
  const listId = `${base}-list`;
  const optionId = (id: string) => `${base}-option-${id}`;
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // null: the list shows every region; a string: the person is filtering.
  const [query, setQuery] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);

  const selectedName = regions.find((item) => item.id === selectedId)?.name;
  const term = normalizeSearch(query ?? '');
  const options = term
    ? regions.filter((item) => normalizeSearch(item.name).includes(term))
    : regions;
  const activeIndex = options.findIndex((item) => item.id === activeId);

  useEffect(() => {
    if (!open || !activeId) return;
    document
      .getElementById(optionId(activeId))
      ?.scrollIntoView?.({ block: 'nearest' });
    // optionId depends only on the stable base id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeId]);

  const show = () => {
    setQuery(null);
    setActiveId(selectedId);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery(null);
    setActiveId(null);
  };
  const choose = (id: string) => {
    onSelect(id);
    close();
  };
  const move = (index: number) => {
    if (!options.length) return;
    const bounded = Math.max(0, Math.min(options.length - 1, index));
    setActiveId(options[bounded].id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        if (!open || event.altKey) {
          if (!open) show();
          return;
        }
        const step = event.key === 'ArrowDown' ? 1 : -1;
        move(activeIndex === -1 ? (step > 0 ? 0 : options.length - 1) : activeIndex + step);
        return;
      }
      case 'PageDown':
      case 'PageUp':
        if (!open) return;
        event.preventDefault();
        move((activeIndex === -1 ? 0 : activeIndex) + (event.key === 'PageDown' ? 10 : -10));
        return;
      case 'Home':
      case 'End':
        if (!open) return;
        event.preventDefault();
        move(event.key === 'Home' ? 0 : options.length - 1);
        return;
      case 'Enter':
        if (!open) return;
        event.preventDefault();
        if (activeIndex !== -1) choose(options[activeIndex].id);
        else if (options.length === 1) choose(options[0].id);
        return;
      case 'Escape':
        if (!open) return;
        event.preventDefault();
        close();
        return;
      case 'Tab':
        if (open) close();
    }
  };

  return (
    <div className="region-combobox">
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      <div className={`region-combobox-field${open ? ' is-open' : ''}`}>
        {/* A text input cannot wrap, so the closed field shows the full name
            in this layer; the input stays the accessible, focusable control. */}
        <span className="region-combobox-display" aria-hidden="true">
          {selectedName ?? 'Choose a region'}
        </span>
        <input
          ref={input}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={
            open && activeIndex !== -1 ? optionId(options[activeIndex].id) : undefined
          }
          autoComplete="off"
          spellCheck={false}
          placeholder="Type to filter, e.g. Caspian"
          value={open && query !== null ? query : (selectedName ?? '')}
          onClick={() => {
            if (!open) {
              show();
              input.current?.select();
            }
          }}
          onChange={(event) => {
            const next = event.target.value;
            const nextTerm = normalizeSearch(next);
            const first = regions.find((item) =>
              normalizeSearch(item.name).includes(nextTerm)
            );
            setQuery(next);
            setActiveId(first?.id ?? null);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
        />
        <button
          type="button"
          className="region-combobox-toggle"
          tabIndex={-1}
          aria-label={open ? 'Hide regions' : 'Show all regions'}
          aria-controls={listId}
          aria-expanded={open}
          // Keep focus in the input so the list does not close on blur.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (open) close();
            else {
              show();
              input.current?.focus();
            }
          }}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </button>
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label={label}
        className="region-combobox-list"
        hidden={!open}
      >
        {open &&
          options.map((item) => {
            const record = values.get(item.id);
            const selected = item.id === selectedId;
            return (
              <li
                key={item.id}
                id={optionId(item.id)}
                role="option"
                aria-selected={selected}
                className={item.id === activeId ? 'active' : undefined}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => {
                  if (item.id !== activeId) setActiveId(item.id);
                }}
                onClick={() => choose(item.id)}
              >
                <span className="region-combobox-check" aria-hidden="true">
                  {selected && (
                    <svg viewBox="0 0 16 16" width="16" height="16">
                      <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" />
                    </svg>
                  )}
                </span>
                <span className="region-combobox-name">{item.name}</span>
                <span className="region-combobox-value">
                  {record ? formatTemperature(record) : '—'}
                </span>
              </li>
            );
          })}
      </ul>
      <p className="visually-hidden" role="status" aria-live="polite">
        {open
          ? options.length
            ? `${options.length} ${options.length === 1 ? 'region' : 'regions'}`
            : 'No regions match that name.'
          : ''}
      </p>
      {open && options.length === 0 && (
        <p className="region-combobox-empty">No regions match that name.</p>
      )}
    </div>
  );
}
