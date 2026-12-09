import { createWebTranslator } from "@plannearby/i18n/web";
import { Link, useOutletContext } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import type { WebLocale } from "../locale";
import { HeroShowcase } from "./HeroShowcase";
import { RoleShowcase } from "./RoleShowcase";

export function Home() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const problems = [
    {
      tag: t("web.public.home.problemCard1Tag"),
      title: t("web.public.home.problemCard1Title"),
      body: t("web.public.home.problemCard1Body"),
    },
    {
      tag: t("web.public.home.problemCard2Tag"),
      title: t("web.public.home.problemCard2Title"),
      body: t("web.public.home.problemCard2Body"),
    },
    {
      tag: t("web.public.home.problemCard3Tag"),
      title: t("web.public.home.problemCard3Title"),
      body: t("web.public.home.problemCard3Body"),
    },
  ];

  const steps = [
    { num: "01", title: t("web.public.home.step1Title"), body: t("web.public.home.step1Body") },
    { num: "02", title: t("web.public.home.step2Title"), body: t("web.public.home.step2Body") },
    { num: "03", title: t("web.public.home.step3Title"), body: t("web.public.home.step3Body") },
    { num: "04", title: t("web.public.home.step4Title"), body: t("web.public.home.step4Body") },
    { num: "05", title: t("web.public.home.step5Title"), body: t("web.public.home.step5Body") },
    { num: "06", title: t("web.public.home.step6Title"), body: t("web.public.home.step6Body") },
  ];

  const principles = [
    { title: t("web.public.home.p1Title"), body: t("web.public.home.p1Body") },
    { title: t("web.public.home.p2Title"), body: t("web.public.home.p2Body") },
    { title: t("web.public.home.p3Title"), body: t("web.public.home.p3Body") },
    { title: t("web.public.home.p4Title"), body: t("web.public.home.p4Body") },
  ];

  const deckKpis = [
    { val: t("web.public.home.deckKpi1Val"), label: t("web.public.home.deckKpi1Label") },
    { val: t("web.public.home.deckKpi2Val"), label: t("web.public.home.deckKpi2Label") },
    { val: t("web.public.home.deckKpi3Val"), label: t("web.public.home.deckKpi3Label") },
    { val: t("web.public.home.deckKpi4Val"), label: t("web.public.home.deckKpi4Label") },
  ];

  return (
    <>
      <section className="pn-hero">
        <div className="pn-container">
          <div className="pn-hero-grid">
            <div className="pn-hero-copy">
              <span className="pn-eyebrow">
                <span className="pn-live-dot" aria-hidden="true" />
                {t("web.public.home.eyebrow")}
              </span>

              <h1 className="pn-h1">{t("web.public.home.h1")}</h1>
              <p className="pn-lead">{t("web.public.home.lead")}</p>

              <div className="pn-hero-actions">
                <Link to="/portal/register" className="pn-btn pn-btn--primary pn-btn--lg">
                  {t("web.public.home.ctaPrimary")}
                </Link>
                <Link to={localizedPath(locale.tag, "/deck")} className="pn-btn pn-btn--secondary pn-btn--lg">
                  {t("web.public.home.ctaDeck")}
                </Link>
              </div>

              <Link to="/portal/sign-in" className="text-supporting font-semibold text-brand-ink underline underline-offset-4">
                {t("web.public.home.ctaSignIn")}
              </Link>

              <ul className="pn-hero-facts">
                <li>{t("web.public.home.factQuotes")}</li>
                <li>{t("web.public.home.factDirect")}</li>
                <li>{t("web.public.home.factNoGps")}</li>
              </ul>
            </div>

            <HeroShowcase locale={locale.tag} />
          </div>
        </div>
      </section>

      <section className="pn-section pn-section--tinted">
        <div className="pn-container">
          <div className="pn-section-head">
            <span className="pn-eyebrow">{t("web.public.home.problemEyebrow")}</span>
            <h2 className="pn-h2">{t("web.public.home.problemTitle")}</h2>
            <p className="pn-lead">{t("web.public.home.problemLead")}</p>
          </div>

          <div className="pn-grid-3">
            {problems.map((card) => (
              <article key={card.title} className="pn-panel">
                <span className="pn-chip">{card.tag}</span>
                <h3 className="pn-h3">{card.title}</h3>
                <p className="pn-muted leading-relaxed">{card.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container">
          <div className="pn-section-head">
            <span className="pn-eyebrow">{t("web.public.home.flowEyebrow")}</span>
            <h2 className="pn-h2">{t("web.public.home.flowTitle")}</h2>
            <p className="pn-lead">{t("web.public.home.flowLead")}</p>
          </div>

          <ol className="pn-steps-grid">
            {steps.map((step) => (
              <li key={step.num} className="pn-step-card">
                <span className="pn-step-num" aria-hidden="true">{step.num}</span>
                <h3 className="pn-h3">{step.title}</h3>
                <p className="pn-muted leading-relaxed">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="pn-section pn-section--tinted">
        <div className="pn-container">
          <div className="pn-section-head">
            <span className="pn-eyebrow">{t("web.public.home.rolesEyebrow")}</span>
            <h2 className="pn-h2">{t("web.public.home.rolesTitle")}</h2>
            <p className="pn-lead">{t("web.public.home.rolesLead")}</p>
          </div>

          <RoleShowcase locale={locale.tag} />
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container">
          <div className="pn-section-head">
            <span className="pn-eyebrow">{t("web.public.home.principlesEyebrow")}</span>
            <h2 className="pn-h2">{t("web.public.home.principlesTitle")}</h2>
          </div>

          <div className="pn-grid-2">
            {principles.map((item) => (
              <article key={item.title} className="pn-panel">
                <h3 className="pn-h3">{item.title}</h3>
                <p className="pn-muted leading-relaxed">{item.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pn-section pn-section--tinted">
        <div className="pn-container">
          <div className="pn-section-head">
            <span className="pn-eyebrow">{t("web.public.home.categoriesEyebrow")}</span>
            <h2 className="pn-h2">{t("web.public.home.categoriesTitle")}</h2>
          </div>

          <div className="pn-grid-2">
            <article className="pn-panel">
              <span className="pn-chip pn-chip--live">{t("web.public.home.catNowTag")}</span>
              <h3 className="pn-h3">{t("web.public.home.catNowTitle")}</h3>
              <p className="pn-muted leading-relaxed">{t("web.public.home.catNowBody")}</p>
              <div className="pt-1">
                <Link to={localizedPath(locale.tag, "/services/repairs")} className="pn-btn pn-btn--secondary">
                  {t("web.public.home.catNowCta")}
                </Link>
              </div>
            </article>

            <article className="pn-panel">
              <span className="pn-chip pn-chip--neutral">{t("web.public.home.catLaterTag")}</span>
              <h3 className="pn-h3">{t("web.public.home.catLaterTitle")}</h3>
              <p className="pn-muted leading-relaxed">{t("web.public.home.catLaterBody")}</p>
              <div className="pt-1">
                <Link to={localizedPath(locale.tag, "/services")} className="pn-btn pn-btn--secondary">
                  {t("web.public.home.catLaterCta")}
                </Link>
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container">
          <div className="pn-deck-banner">
            <div className="space-y-4">
              <span className="pn-eyebrow pn-eyebrow--night">
                <span className="pn-live-dot" aria-hidden="true" />
                {t("web.public.home.deckEyebrow")}
              </span>
              <h2 className="pn-h2">{t("web.public.home.deckTitle")}</h2>
              <p className="leading-relaxed" style={{ color: "#C4DDD3" }}>{t("web.public.home.deckBody")}</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link to={localizedPath(locale.tag, "/deck")} className="pn-btn pn-btn--live pn-btn--lg">
                  {t("web.public.home.deckCta")}
                </Link>
                <Link to="/portal/sign-in" className="pn-btn pn-btn--on-night pn-btn--lg">
                  {t("web.public.nav.openApp")}
                </Link>
              </div>
            </div>

            <div className="pn-deck-kpi-strip">
              {deckKpis.map((kpi) => (
                <div key={kpi.val} className="pn-deck-kpi">
                  <span className="pn-deck-kpi-val">{kpi.val}</span>
                  <span className="pn-deck-kpi-label">{kpi.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="pn-section pn-section--tight">
        <div className="pn-container">
          <div className="pn-panel flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div className="space-y-2 max-w-2xl">
              <h2 className="pn-h2">{t("web.public.home.finalTitle")}</h2>
              <p className="pn-muted leading-relaxed">{t("web.public.home.finalBody")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/portal/register" className="pn-btn pn-btn--primary pn-btn--lg">
                {t("web.public.nav.register")}
              </Link>
              <Link to="/portal/sign-in" className="pn-btn pn-btn--secondary pn-btn--lg">
                {t("web.public.nav.signIn")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
