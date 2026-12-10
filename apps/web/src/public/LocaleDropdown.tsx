import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { FlagIcon } from "./flags";
import { saveLocalePreference } from "./locale";

type BaseProps = {
  currentTag: LocaleTag;
  label: string;
};

type LinkModeProps = BaseProps & {
  hrefFor: (tag: LocaleTag) => string;
  onSelect?: (tag: LocaleTag) => void;
};

type ActionModeProps = BaseProps & {
  hrefFor?: undefined;
  onSelect: (tag: LocaleTag) => void;
};

export type LocaleDropdownProps = LinkModeProps | ActionModeProps;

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

export function LocaleDropdown({ currentTag, label, hrefFor, onSelect }: LocaleDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const current = enabledLocales.find((entry) => entry.tag === currentTag) ?? enabledLocales[0]!;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function focusItem(index: number) {
    const items = menuRef.current?.querySelectorAll<HTMLElement>("[data-locale-option]");
    if (!items?.length) return;
    const clamped = ((index % items.length) + items.length) % items.length;
    items[clamped]?.focus();
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        const currentIndex = enabledLocales.findIndex((entry) => entry.tag === current.tag);
        focusItem(currentIndex >= 0 ? currentIndex : 0);
      });
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = menuRef.current?.querySelectorAll<HTMLElement>("[data-locale-option]");
    if (!items?.length) return;
    const active = Array.prototype.indexOf.call(items, document.activeElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItem(active + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItem(active - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusItem(items.length - 1);
    }
  }

  function choose(tag: LocaleTag) {
    saveLocalePreference(tag);
    onSelect?.(tag);
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="pn-locale-dropdown" data-open={open ? "true" : undefined}>
      <button
        ref={triggerRef}
        type="button"
        className="pn-locale-trigger"
        aria-label={`${label}: ${current.autonym}`}
        title={`${label}: ${current.autonym}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
      >
        <FlagIcon code={current.flag} className="pn-locale-trigger-flag" />
        <ChevronDownIcon />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className="pn-locale-menu"
          onKeyDown={handleMenuKeyDown}
        >
          {enabledLocales.map((entry) => {
            const active = entry.tag === current.tag;
            const content = (
              <>
                <FlagIcon code={entry.flag} className="pn-locale-option-flag" />
                <span className="pn-locale-option-name">{entry.autonym}</span>
                {active && <CheckIcon />}
              </>
            );
            if (hrefFor) {
              return (
                <Link
                  key={entry.tag}
                  to={hrefFor(entry.tag)}
                  role="menuitemradio"
                  aria-checked={active}
                  lang={entry.tag}
                  data-locale-option=""
                  className={`pn-locale-option${active ? " is-active" : ""}`}
                  onClick={() => choose(entry.tag)}
                >
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={entry.tag}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                lang={entry.tag}
                data-locale-option=""
                className={`pn-locale-option${active ? " is-active" : ""}`}
                onClick={() => choose(entry.tag)}
              >
                {content}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
