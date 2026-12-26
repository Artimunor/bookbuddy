import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";

export type PickerOption<T extends string = string> = {
  value: T;
  name: string;
  flag?: ReactNode;
  /** Set only when `name` is written in that language. */
  lang?: string;
};

type PickerSearch<T extends string> = {
  label: string;
  empty: string;
  find: (query: string, limit: number) => readonly PickerOption<T>[];
  /** Only for lists too long to show whole. */
  step?: { size: number; more: string };
};

export type PickerProps<T extends string> = {
  label: string;
  value: T;
  /** With `search` these only name the current value on the trigger. */
  options: readonly PickerOption<T>[];
  placeholder?: string;
  search?: PickerSearch<T>;
  /** A flag-only header button in place of the labelled field. */
  compact?: boolean;
  /** Short names in columns; otherwise one per line. */
  grid?: boolean;
  hint?: string;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
} & (
  | { hrefFor: (value: T) => string; onSelect?: (value: T) => void }
  | { hrefFor?: undefined; onSelect: (value: T) => void }
);

/** Where an arrow, Home or End key leads among `count` rows laid out in `columns`. */
export function nextRow(key: string, active: number, count: number, columns: number): number | undefined {
  switch (key) {
    case "Home": return 0;
    case "End": return count - 1;
    case "ArrowRight": return (active + 1) % count;
    case "ArrowLeft": return (active - 1 + count) % count;
    case "ArrowDown": return active + columns < count ? active + columns : active % columns;
    case "ArrowUp": return active >= columns ? active - columns : active + columns * Math.floor((count - 1 - active) / columns);
    default: return undefined;
  }
}

const rowSelector = '[role="menuitemradio"], [role="menuitem"]';

function ChevronDownIcon() {
  return (
    <svg className="bb-picker-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="bb-picker-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg className="pn-flag" viewBox="0 0 24 18" fill="none" stroke="currentColor" strokeWidth="1.4"
      aria-hidden="true" focusable="false">
      <circle cx="12" cy="9" r="7.5" />
      <path d="M4.5 9h15M12 1.5c4 4 4 11 0 15-4-4-4-11 0-15" />
    </svg>
  );
}

export function Picker<T extends string>({
  label, value, options, placeholder, search, compact = false, grid = false, hint, name, invalid, disabled, hrefFor, onSelect,
}: PickerProps<T>) {
  // The side of the trigger an anchored panel opens on, decided once per opening.
  const [open, setOpen] = useState<false | "above" | "below">(false);
  const [query, setQuery] = useState("");
  const step = search?.step?.size ?? Infinity;
  const [limit, setLimit] = useState(step);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const triggerId = `${id}-trigger`;
  const panelId = `${id}-panel`;
  const hintId = `${id}-hint`;
  const selected = options.find((entry) => entry.value === value) ?? (placeholder === undefined ? options[0] : undefined);
  const shownName = selected?.name ?? placeholder;
  const accessibleName = `${label}: ${shownName}`;
  const flagged = options.some((entry) => entry.flag);

  const found = !open ? [] : search ? search.find(query, limit + 1) : options;
  const rows = found.length > limit ? found.slice(0, limit) : found;
  // Short lists and long names get wider columns, so a name stays on one line.
  const roomy = grid && (options.length <= 8 || options.some((entry) => entry.name.length > 17));

  function close() {
    panelRef.current?.hidePopover();
    triggerRef.current?.focus();
  }

  function choose(next: T) {
    close();
    // A link is followed, and the choice remembered, even when it is already the current one.
    if (hrefFor || next !== value) onSelect?.(next);
  }

  function showMore() {
    const first = rows.length;
    flushSync(() => setLimit(limit + step));
    menuRef.current?.querySelectorAll<HTMLElement>(rowSelector)[first]?.focus();
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!disabled && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      panelRef.current?.togglePopover(true);
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Safari reports the key that ends a composition as 229 with isComposing already false.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    // Focusing the trigger first lets Tab carry on from it.
    if (event.key === "Tab") return close();
    if (event.key === "Escape") {
      event.preventDefault();
      return close();
    }
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLElement>(rowSelector));
    const box = searchRef.current;
    if (box && event.target === box) {
      if (event.key !== "ArrowDown" && event.key !== "Enter") return;
      // Enter would otherwise submit the form around the picker.
      event.preventDefault();
      const checked = query ? null : menu.querySelector<HTMLElement>('[aria-checked="true"]');
      (checked ?? items[0])?.focus();
      return;
    }
    // Links, unlike buttons, do not take Space themselves.
    if (event.key === " " && document.activeElement instanceof HTMLAnchorElement) {
      event.preventDefault();
      return document.activeElement.click();
    }
    const active = items.indexOf(document.activeElement as HTMLElement);
    const columns = getComputedStyle(menu).gridTemplateColumns.split(" ").length;
    if (box) {
      if (event.key === "ArrowUp" && active < columns) {
        event.preventDefault();
        return box.focus();
      }
      const typed = event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
      // Not prevented, so the key lands in the box.
      if (typed || event.key === "Backspace") return box.focus();
    }
    const next = nextRow(event.key, active, items.length, columns);
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div className={compact ? "bb-picker" : "bb-picker bb-field"} data-open={open ? "true" : undefined}>
      {!compact && (
        // As with a native select, the label focuses the control; opening would fight light dismiss.
        <label htmlFor={triggerId} className="text-label" onClick={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}>
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        name={name}
        className={compact ? "bb-picker-trigger" : "bb-input bb-picker-field"}
        popoverTarget={disabled ? undefined : panelId}
        // Not `disabled`: the trigger keeps focus while the choice it just made is being saved.
        aria-disabled={disabled || undefined}
        aria-invalid={invalid || undefined}
        aria-label={accessibleName}
        aria-describedby={hint ? hintId : undefined}
        title={compact ? accessibleName : undefined}
        aria-haspopup={search ? "dialog" : "menu"}
        aria-expanded={open !== false}
        aria-controls={panelId}
        onKeyDown={handleTriggerKeyDown}
      >
        {flagged && (selected?.flag ?? <GlobeIcon />)}
        {!compact && (
          <span className={selected ? "bb-picker-name" : "bb-picker-name text-muted"} dir="auto" lang={selected?.lang}>{shownName}</span>
        )}
        <ChevronDownIcon />
      </button>
      {hint && <p id={hintId} className="text-supporting text-muted">{hint}</p>}

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        className="bb-picker-panel"
        role={search ? "dialog" : undefined}
        aria-label={search ? label : undefined}
        data-search={search ? "true" : undefined}
        data-side={open || undefined}
        onKeyDown={handlePanelKeyDown}
        onBeforeToggle={(event) => {
          if (event.newState !== "open") return;
          const trigger = triggerRef.current!.getBoundingClientRect();
          const below = window.innerHeight - trigger.bottom;
          // The panel must have its content before it is shown and positioned.
          flushSync(() => {
            setQuery("");
            setLimit(step);
            setOpen(below < 384 && trigger.top > below ? "above" : "below");
          });
        }}
        onToggle={(event) => {
          if (event.newState !== "open") return setOpen(false);
          const panel = event.currentTarget;
          const checked = menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]');
          if (checked) panel.scrollTop = checked.offsetTop - (panel.clientHeight - checked.offsetHeight) / 2;
          // A touch keyboard would cover the list, so only a fine pointer starts in the box.
          const start = searchRef.current && window.matchMedia("(pointer: fine)").matches
            ? searchRef.current
            : checked ?? menuRef.current?.querySelector<HTMLElement>(rowSelector);
          start?.focus({ preventScroll: true });
        }}
      >
        {open && (
          <>
            <p className="bb-picker-heading" aria-hidden="true">{label}</p>
            {search && (
              <div className="bb-picker-search">
                <input ref={searchRef} type="search" className="bb-input" dir="auto" autoComplete="off" enterKeyHint="search"
                  aria-label={search.label} placeholder={search.label} value={query}
                  onChange={(event) => {
                    // The query is not part of any form around the picker.
                    event.stopPropagation();
                    setQuery(event.currentTarget.value);
                    setLimit(step);
                    panelRef.current!.scrollTop = 0;
                  }} />
              </div>
            )}
            <div ref={menuRef} role="menu" aria-label={label} className="bb-picker-menu"
              data-grid={grid || undefined} data-roomy={roomy || undefined}>
              {rows.map((entry) => {
                const active = entry.value === selected?.value;
                const props = {
                  role: "menuitemradio",
                  "aria-checked": active,
                  lang: entry.lang,
                  className: "bb-picker-option",
                  onClick: () => choose(entry.value),
                };
                const content = (
                  <>
                    {flagged && (entry.flag ?? <GlobeIcon />)}
                    <span className="bb-picker-name" dir="auto">{entry.name}</span>
                    {active && <CheckIcon />}
                  </>
                );
                return hrefFor ? (
                  <Link key={entry.value} to={hrefFor(entry.value)} {...props}>{content}</Link>
                ) : (
                  <button key={entry.value} type="button" {...props}>{content}</button>
                );
              })}
              {search?.step && found.length > limit && (
                <button type="button" role="menuitem" className="bb-picker-option bb-picker-more" onClick={showMore}>
                  {search.step.more}
                </button>
              )}
            </div>
            {search && <p role="status" className="bb-picker-empty">{rows.length ? "" : search.empty}</p>}
          </>
        )}
      </div>
    </div>
  );
}
