import { createWebTranslator } from "@plannearby/i18n/web";
import { Link, useOutletContext } from "react-router";
import type { WebLocale } from "../locale";

export function PublicHelp() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const faqs = [
    { q: t("web.public.help.q1"), a: t("web.public.help.a1") },
    { q: t("web.public.help.q2"), a: t("web.public.help.a2") },
    { q: t("web.public.help.q3"), a: t("web.public.help.a3") },
    { q: t("web.public.help.q4"), a: t("web.public.help.a4") },
    { q: t("web.public.help.q5"), a: t("web.public.help.a5") },
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container pn-container--narrow space-y-4">
          <span className="pn-eyebrow">{t("web.public.help.eyebrow")}</span>
          <h1 className="pn-h1">{t("web.public.help.title")}</h1>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container pn-container--narrow space-y-8">
          <div className="pn-faq-list">
            {faqs.map((item, index) => (
              <details key={item.q} className="pn-faq-item" open={index === 0}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>

          <div className="pn-panel flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-bold">{t("web.public.help.supportCta")}</p>
              <p className="text-supporting pn-muted">{t("web.public.footer.pilotNotice")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link to="/portal/help" className="pn-btn pn-btn--primary">
                {t("web.public.help.supportCta")}
              </Link>
              <Link to="/portal/sign-in" className="pn-btn pn-btn--secondary">
                {t("web.public.nav.signIn")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
