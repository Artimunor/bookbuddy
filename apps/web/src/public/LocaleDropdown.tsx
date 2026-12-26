import { enabledLocales, type LocaleFlag, type LocaleTag } from "@plannearby/i18n/locales";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { FlagIcon } from "./flags";

export type LanguageOption<T extends string = string> = {
  value: T;
  name: string;
  flag?: LocaleFlag;
  /** Set only when `name` is written in that language. */
  lang?: string;
};

export const appLanguages: readonly LanguageOption<LocaleTag>[] = enabledLocales.map(
  ({ tag, autonym, flag }) => ({ value: tag, name: autonym, flag, lang: tag }),
);

export type LocaleDropdownProps<T extends string> = {
  label: string;
  value: T;
  options: readonly LanguageOption<T>[];
  /** A labelled form control in place of the flag-only header button. */
  field?: boolean;
  hint?: string;
  disabled?: boolean;
} & (
  | { hrefFor: (value: T) => string; onSelect?: (value: T) => void }
  | { hrefFor?: undefined; onSelect: (value: T) => void }
);

function ChevronDownIcon() {
  return (
    <svg
      className="pn-locale-chevron"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m4 6 4 4 4-4" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="pn-locale-check"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3.5 8.5 3 3 6-6.5" />
    </svg>
  );
}

function OptionFlag({ flag, className }: { flag: LocaleFlag | undefined; className: string }) {
  if (flag) return <FlagIcon code={flag} className={className} />;
  return (
    <svg
      className={`pn-flag ${className}`}
      viewBox="0 0 24 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="9" r="7.5" />
      <path d="M4.5 9h15M12 1.5c4 4 4 11 0 15-4-4-4-11 0-15" />
    </svg>
  );
}

export function LocaleDropdown<T extends string>({
  label,
  value,
  options,
  field = false,
  hint,
  disabled,
  hrefFor,
  onSelect,
}: LocaleDropdownProps<T>) {
  // The side of the trigger an anchored panel opens on, decided once per opening.
  const [open, setOpen] = useState<false | "above" | "below">(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const triggerId = `${id}-trigger`;
  const panelId = `${id}-panel`;
  const hintId = `${id}-hint`;
  const selected = options.find((entry) => entry.value === value) ?? options[0]!;
  const name = `${label}: ${selected.name}`;
  // Short lists and long names get wider columns, so a name stays on one line.
  const roomy = options.length <= 8 || options.some((entry) => entry.name.length > 17);

  function close() {
    panelRef.current?.hidePopover();
    triggerRef.current?.focus();
  }

  function choose(next: T) {
    close();
    onSelect?.(next);
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!disabled && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      panelRef.current?.togglePopover(true);
    }
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Focusing the trigger first lets Tab carry on from it.
    if (event.key === "Tab") return close();
    if (event.key === "Escape") {
      event.preventDefault();
      return close();
    }
    const menu = menuRef.current;
    if (!menu) return;
    // Links, unlike buttons, do not take Space themselves.
    if (event.key === " " && document.activeElement instanceof HTMLAnchorElement) {
      event.preventDefault();
      return document.activeElement.click();
    }
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    const count = items.length;
    const active = items.indexOf(document.activeElement as HTMLElement);
    const columns = getComputedStyle(menu).gridTemplateColumns.split(" ").length;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else if (event.key === "ArrowRight") next = (active + 1) % count;
    else if (event.key === "ArrowLeft") next = (active - 1 + count) % count;
    else if (event.key === "ArrowDown") next = active + columns < count ? active + columns : active % columns;
    else if (event.key === "ArrowUp")
      next = active >= columns ? active - columns : active + columns * Math.floor((count - 1 - active) / columns);
    else return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div className={field ? "pn-locale-dropdown bb-field" : "pn-locale-dropdown"} data-open={open ? "true" : undefined}>
      {field && (
        // As with a native select, the label focuses the control; opening would fight light dismiss.
        <label
          htmlFor={triggerId}
          className="text-label"
          onClick={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={field ? "bb-input pn-locale-field" : "pn-locale-trigger"}
        popoverTarget={disabled ? undefined : panelId}
        // Not `disabled`: the trigger keeps focus while the choice it just made is being saved.
        aria-disabled={disabled || undefined}
        aria-label={name}
        aria-describedby={hint ? hintId : undefined}
        title={field ? undefined : name}
        aria-haspopup="menu"
        aria-expanded={open !== false}
        aria-controls={panelId}
        onKeyDown={handleTriggerKeyDown}
      >
        <OptionFlag flag={selected.flag} className="pn-locale-trigger-flag" />
        {field && <span className="pn-locale-option-name" lang={selected.lang}>{selected.name}</span>}
        <ChevronDownIcon />
      </button>
      {hint && <p id={hintId} className="text-supporting text-muted">{hint}</p>}

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        className="pn-locale-panel"
        data-side={open || undefined}
        onKeyDown={handlePanelKeyDown}
        onBeforeToggle={(event) => {
          // The panel must have its content before it is shown and positioned.
          if (event.newState !== "open") return;
          const trigger = triggerRef.current!.getBoundingClientRect();
          const below = window.innerHeight - trigger.bottom;
          flushSync(() => setOpen(below < 384 && trigger.top > below ? "above" : "below"));
        }}
        onToggle={(event) => {
          if (event.newState === "open") {
            menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
          } else setOpen(false);
        }}
      >
        {open && (
          <>
            <p className="pn-locale-heading" aria-hidden="true">{label}</p>
            <div ref={menuRef} role="menu" aria-label={label} className="pn-locale-menu" data-roomy={roomy || undefined}>
              {options.map((entry) => {
                const active = entry === selected;
                const props = {
                  role: "menuitemradio",
                  "aria-checked": active,
                  lang: entry.lang,
                  className: "pn-locale-option",
                  onClick: () => choose(entry.value),
                };
                const content = (
                  <>
                    <OptionFlag flag={entry.flag} className="pn-locale-option-flag" />
                    <span className="pn-locale-option-name">{entry.name}</span>
                    {active && <CheckIcon />}
                  </>
                );
                return hrefFor ? (
                  <Link key={entry.value} to={hrefFor(entry.value)} {...props}>{content}</Link>
                ) : (
                  <button key={entry.value} type="button" {...props}>{content}</button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
