import { createWebTranslator } from "@plannearby/i18n/web";
import { useOutletContext } from "react-router";
import type { WebLocale } from "../locale";

export function Privacy() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const sections = [
    { title: t("web.public.privacy.s1Title"), body: t("web.public.privacy.s1Body") },
    { title: t("web.public.privacy.s2Title"), body: t("web.public.privacy.s2Body") },
    { title: t("web.public.privacy.s3Title"), body: t("web.public.privacy.s3Body") },
    { title: t("web.public.privacy.s5Title"), body: t("web.public.privacy.s5Body") },
    { title: t("web.public.privacy.s4Title"), body: t("web.public.privacy.s4Body") },
    { title: t("web.public.privacy.s6Title"), body: t("web.public.privacy.s6Body") },
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container pn-container--narrow space-y-4">
          <span className="pn-eyebrow">{t("web.public.privacy.eyebrow")}</span>
          <h1 className="pn-h1">{t("web.public.privacy.title")}</h1>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container pn-container--narrow pn-prose">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="pn-h3">{section.title}</h2>
              <p>{section.body}</p>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}

export function Terms() {
  const locale = useOutletContext<WebLocale>();
  const { t } = createWebTranslator(locale.tag);

  const sections = [
    { title: t("web.public.terms.s1Title"), body: t("web.public.terms.s1Body") },
    { title: t("web.public.terms.s2Title"), body: t("web.public.terms.s2Body") },
    { title: t("web.public.terms.s3Title"), body: t("web.public.terms.s3Body") },
  ];

  return (
    <>
      <section className="pn-page-hero">
        <div className="pn-container pn-container--narrow space-y-4">
          <span className="pn-eyebrow">{t("web.public.terms.eyebrow")}</span>
          <h1 className="pn-h1">{t("web.public.terms.title")}</h1>
        </div>
      </section>

      <section className="pn-section">
        <div className="pn-container pn-container--narrow pn-prose">
          {sections.map((section) => (
            <section key={section.title}>
              <h2 className="pn-h3">{section.title}</h2>
              <p>{section.body}</p>
            </section>
          ))}
        </div>
      </section>
    </>
  );
}
