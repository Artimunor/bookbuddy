import type { LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useState } from "react";
import { Link } from "react-router";

type RoleId = "customer" | "foreman" | "worker" | "admin";

export function RoleShowcase({ locale }: { locale: LocaleTag }) {
  const { t } = createWebTranslator(locale);
  const [active, setActive] = useState<RoleId>("customer");

  const roles: Record<RoleId, {
    tab: string;
    surface: string;
    title: string;
    desc: string;
    bullets: [string, string, string];
  }> = {
    customer: {
      tab: t("web.public.home.roleCustomerTab"),
      surface: t("web.public.home.roleCustomerSurface"),
      title: t("web.public.home.roleCustomerTitle"),
      desc: t("web.public.home.roleCustomerDesc"),
      bullets: [
        t("web.public.home.roleCustomerB1"),
        t("web.public.home.roleCustomerB2"),
        t("web.public.home.roleCustomerB3"),
      ],
    },
    foreman: {
      tab: t("web.public.home.roleForemanTab"),
      surface: t("web.public.home.roleForemanSurface"),
      title: t("web.public.home.roleForemanTitle"),
      desc: t("web.public.home.roleForemanDesc"),
      bullets: [
        t("web.public.home.roleForemanB1"),
        t("web.public.home.roleForemanB2"),
        t("web.public.home.roleForemanB3"),
      ],
    },
    worker: {
      tab: t("web.public.home.roleWorkerTab"),
      surface: t("web.public.home.roleWorkerSurface"),
      title: t("web.public.home.roleWorkerTitle"),
      desc: t("web.public.home.roleWorkerDesc"),
      bullets: [
        t("web.public.home.roleWorkerB1"),
        t("web.public.home.roleWorkerB2"),
        t("web.public.home.roleWorkerB3"),
      ],
    },
    admin: {
      tab: t("web.public.home.roleAdminTab"),
      surface: t("web.public.home.roleAdminSurface"),
      title: t("web.public.home.roleAdminTitle"),
      desc: t("web.public.home.roleAdminDesc"),
      bullets: [
        t("web.public.home.roleAdminB1"),
        t("web.public.home.roleAdminB2"),
        t("web.public.home.roleAdminB3"),
      ],
    },
  };

  const order: RoleId[] = ["customer", "foreman", "worker", "admin"];
  const current = roles[active];

  return (
    <div>
      <div className="pn-role-tabs" role="tablist" aria-label={t("web.public.home.rolesEyebrow")}>
        {order.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`role-tab-${id}`}
            aria-selected={active === id}
            aria-controls={`role-panel-${id}`}
            className="pn-role-tab"
            onClick={() => setActive(id)}
          >
            {roles[id].tab}
          </button>
        ))}
      </div>

      <div id={`role-panel-${active}`} role="tabpanel" aria-labelledby={`role-tab-${active}`} className="pn-role-stage">
        <div className="space-y-4">
          <span className="pn-chip">{current.surface}</span>
          <h3 className="pn-h2">{current.title}</h3>
          <p className="pn-muted leading-relaxed">{current.desc}</p>
          <ul className="pn-bullet-list">
            {current.bullets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        <div className="pn-panel pn-panel--night justify-between">
          <div className="space-y-3">
            <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.home.roleCardHint")}</span>
            <p className="leading-relaxed pn-muted">{t("web.public.home.roleCardRule")}</p>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link to="/portal/register" className="pn-btn pn-btn--live">
              {t("web.public.nav.register")}
            </Link>
            <Link to="/portal/sign-in" className="pn-btn pn-btn--on-night">
              {t("web.public.nav.signIn")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
