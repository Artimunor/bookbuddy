import { createWebTranslator } from "@plannearby/i18n/web";
import { Link, useOutletContext } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import type { WebLocale } from "../locale";

export function Book() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const cards = [
    { title: t("web.public.book.c1Title"), body: t("web.public.book.c1Body") },
    { title: t("web.public.book.c2Title"), body: t("web.public.book.c2Body") },
    { title: t("web.public.book.c3Title"), body: t("web.public.book.c3Body") },
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container space-y-4">
          <span className="pn-eyebrow">
            <span className="pn-live-dot" aria-hidden="true" />
            {t("web.public.book.eyebrow")}
          </span>
          <h1 className="pn-h1 max-w-4xl">{t("web.public.book.title")}</h1>
          <p className="pn-lead">{t("web.public.book.lead")}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link to="/portal/new/describe" className="pn-btn pn-btn--primary pn-btn--lg">
              {t("web.public.book.ctaStart")}
            </Link>
            <Link to="/portal/register" className="pn-btn pn-btn--secondary pn-btn--lg">
              {t("web.public.nav.register")}
            </Link>
            <Link to="/portal/sign-in" className="pn-btn pn-btn--ghost pn-btn--lg">
              {t("web.public.nav.signIn")}
            </Link>
          </div>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container space-y-8">
          <div className="pn-grid-3">
            {cards.map((card) => (
              <article key={card.title} className="pn-panel">
                <h2 className="pn-h3">{card.title}</h2>
                <p className="pn-muted leading-relaxed">{card.body}</p>
              </article>
            ))}
          </div>

          <div className="pn-panel flex flex-wrap items-center justify-between gap-4">
            <p className="pn-muted">{t("web.public.home.showcaseQuoteNote")}</p>
            <Link to={localizedPath(locale.tag, "/services/repairs")} className="pn-btn pn-btn--secondary">
              {t("web.public.home.catNowCta")}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
