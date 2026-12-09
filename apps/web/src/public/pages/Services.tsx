import { createWebTranslator } from "@plannearby/i18n/web";
import { Link, useOutletContext } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import type { WebLocale } from "../locale";

export function Services() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const laterCategories = [
    { title: t("web.public.services.cCleaningTitle"), body: t("web.public.services.cCleaningBody") },
    { title: t("web.public.services.cWellnessTitle"), body: t("web.public.services.cWellnessBody") },
    { title: t("web.public.services.cFitnessTitle"), body: t("web.public.services.cFitnessBody") },
    { title: t("web.public.services.cToursTitle"), body: t("web.public.services.cToursBody") },
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container space-y-4">
          <span className="pn-eyebrow">{t("web.public.services.eyebrow")}</span>
          <h1 className="pn-h1 max-w-4xl">{t("web.public.services.title")}</h1>
          <p className="pn-lead">{t("web.public.services.lead")}</p>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container space-y-10">
          <div className="space-y-4">
            <h2 className="pn-h2">{t("web.public.services.launchTitle")}</h2>
            <article className="pn-panel pn-panel--night">
              <span className="pn-eyebrow pn-eyebrow--night">
                <span className="pn-live-dot" aria-hidden="true" />
                {t("web.public.home.catNowTag")}
              </span>
              <h3 className="pn-h2">{t("web.public.services.repairsTitle")}</h3>
              <p className="pn-muted max-w-3xl leading-relaxed">{t("web.public.services.repairsBody")}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link to={localizedPath(locale.tag, "/services/repairs")} className="pn-btn pn-btn--live">
                  {t("web.public.home.catNowCta")}
                </Link>
                <Link to={localizedPath(locale.tag, "/book")} className="pn-btn pn-btn--on-night">
                  {t("web.public.nav.book")}
                </Link>
              </div>
            </article>
          </div>

          <div className="space-y-4">
            <h2 className="pn-h2">{t("web.public.services.laterTitle")}</h2>
            <div className="pn-grid-2">
              {laterCategories.map((cat) => (
                <article key={cat.title} className="pn-panel">
                  <span className="pn-chip pn-chip--neutral">{t("web.public.home.catLaterTag")}</span>
                  <h3 className="pn-h3">{cat.title}</h3>
                  <p className="pn-muted leading-relaxed">{cat.body}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function Repairs() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const trades = [
    t("web.public.repairs.t1"),
    t("web.public.repairs.t2"),
    t("web.public.repairs.t3"),
    t("web.public.repairs.t4"),
    t("web.public.repairs.t5"),
    t("web.public.repairs.t6"),
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container space-y-4">
          <span className="pn-eyebrow">
            <span className="pn-live-dot" aria-hidden="true" />
            {t("web.public.repairs.eyebrow")}
          </span>
          <h1 className="pn-h1 max-w-4xl">{t("web.public.repairs.title")}</h1>
          <p className="pn-lead">{t("web.public.repairs.lead")}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link to="/portal/new/describe" className="pn-btn pn-btn--primary pn-btn--lg">
              {t("web.public.book.ctaStart")}
            </Link>
            <Link to={localizedPath(locale.tag, "/deck")} className="pn-btn pn-btn--secondary pn-btn--lg">
              {t("web.public.nav.deck")}
            </Link>
          </div>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container space-y-8">
          <div className="pn-panel">
            <h2 className="pn-h2">{t("web.public.repairs.tradesTitle")}</h2>
            <ul className="pn-bullet-list pn-grid-2">
              {trades.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="pn-panel">
            <h2 className="pn-h3">{t("web.public.repairs.limitsTitle")}</h2>
            <p className="pn-muted leading-relaxed">{t("web.public.repairs.limitsBody")}</p>
          </div>
        </div>
      </section>
    </>
  );
}
