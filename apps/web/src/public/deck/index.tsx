import { createWebTranslator } from "@plannearby/i18n/web";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router";
import type { WebLocale } from "../locale";
import { DECK_SLIDE_COUNT, parseSlideParam } from "./data";
import { buildDeckSlides } from "./slides";

type DeckMode = "slides" | "all";

export function Deck() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState<DeckMode>("slides");
  const activeIndex = parseSlideParam(searchParams.get("slide"));

  const slides = useMemo(() => buildDeckSlides(locale.tag), [locale.tag]);

  const goTo = useCallback((nextIndex: number) => {
    const clamped = Math.min(DECK_SLIDE_COUNT - 1, Math.max(0, nextIndex));
    setMode("slides");
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("slide", String(clamped + 1));
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const printDeck = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  useEffect(() => {
    if (mode !== "slides") return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault();
        goTo(activeIndex + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        goTo(activeIndex - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        goTo(0);
      } else if (event.key === "End") {
        event.preventDefault();
        goTo(DECK_SLIDE_COUNT - 1);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, goTo, mode]);

  const progress = ((activeIndex + 1) / slides.length) * 100;

  return (
    <div className="pn-deck-shell">
      <div className="pn-container">
        <div className="pn-deck-toolbar">
          <div className="pn-deck-toolbar-group">
            <button
              type="button"
              className={`pn-btn ${mode === "slides" ? "pn-btn--primary" : "pn-btn--secondary"}`}
              aria-pressed={mode === "slides"}
              onClick={() => setMode("slides")}
            >
              {t("web.public.deck.modeSlides")}
            </button>
            <button
              type="button"
              className={`pn-btn ${mode === "all" ? "pn-btn--primary" : "pn-btn--secondary"}`}
              aria-pressed={mode === "all"}
              onClick={() => setMode("all")}
            >
              {t("web.public.deck.modeAll")}
            </button>
            <button type="button" className="pn-btn pn-btn--ghost" onClick={printDeck}>
              {t("web.public.deck.print")}
            </button>
          </div>

          <div className="pn-deck-toolbar-group">
            {mode === "slides" && (
              <>
                <span className="pn-deck-counter">
                  {t("web.public.deck.slideOf", { current: activeIndex + 1, total: slides.length })}
                </span>
                <button
                  type="button"
                  className="pn-btn pn-btn--secondary"
                  disabled={activeIndex === 0}
                  onClick={() => goTo(activeIndex - 1)}
                >
                  ← {t("web.public.deck.prev")}
                </button>
                <button
                  type="button"
                  className="pn-btn pn-btn--secondary"
                  disabled={activeIndex === slides.length - 1}
                  onClick={() => goTo(activeIndex + 1)}
                >
                  {t("web.public.deck.next")} →
                </button>
              </>
            )}
            <Link to="/portal/sign-in" className="pn-btn pn-btn--live">
              {t("web.public.nav.openApp")}
            </Link>
          </div>
        </div>

        <div className="pn-deck-progress" aria-hidden="true">
          <div className="pn-deck-progress-fill" style={{ inlineSize: mode === "all" ? "100%" : `${progress}%` }} />
        </div>

        <div className="pn-deck-layout">
          <nav className="pn-deck-rail" aria-label={t("web.public.deck.tocAria")}>
            {slides.map((slide, index) => (
              <button
                key={slide.id}
                type="button"
                className="pn-deck-toc-btn"
                aria-current={mode === "slides" && index === activeIndex ? "step" : undefined}
                onClick={() => {
                  if (mode === "all") {
                    document.getElementById(`slide-${slide.id}`)?.scrollIntoView({ behavior: "smooth" });
                  } else {
                    goTo(index);
                  }
                }}
              >
                <span className="pn-deck-toc-num">{slide.number}</span>
                <span>{slide.tocTitle}</span>
              </button>
            ))}
          </nav>

          <div className="pn-slide-stack">
            {slides.map((slide, index) => {
              const hidden = mode === "slides" && index !== activeIndex;
              return (
                <section
                  key={slide.id}
                  id={`slide-${slide.id}`}
                  aria-label={`${slide.number}. ${slide.tocTitle}`}
                  className={`pn-slide${slide.isCover ? " pn-slide--cover" : ""}${hidden ? " pn-slide-hidden" : ""}`}
                >
                  {slide.render({ goTo, printDeck })}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
