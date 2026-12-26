import type { LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useState } from "react";
import { Badge, CrewDots, LiveCapsule, Stamp, TwinBubble } from "../../ui";

type TabId = "live" | "chat" | "quote";

export function HeroShowcase({ locale }: { locale: LocaleTag }) {
  const { t } = createWebTranslator(locale);
  const [tab, setTab] = useState<TabId>("live");

  const stages = [
    { id: "confirmed", label: t("web.public.home.showcaseStage1") },
    { id: "on-the-way", label: t("web.public.home.showcaseStage2") },
    { id: "on-site", label: t("web.public.home.showcaseStage3") },
    { id: "working", label: t("web.public.home.showcaseStage4") },
    { id: "finished", label: t("web.public.home.showcaseStage5") },
  ] as const;

  const tabs: { id: TabId; label: string }[] = [
    { id: "live", label: t("web.public.home.showcaseTabLive") },
    { id: "chat", label: t("web.public.home.showcaseTabChat") },
    { id: "quote", label: t("web.public.home.showcaseTabQuote") },
  ];

  return (
    <aside className="pn-showcase" aria-label={t("web.public.home.showcaseAria")}>
      <div className="pn-showcase-tabs" role="tablist" aria-label={t("web.public.home.showcaseAria")}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`hero-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`hero-panel-${item.id}`}
            className="pn-showcase-tab"
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "live" && (
        <div id="hero-panel-live" role="tabpanel" aria-labelledby="hero-tab-live" className="pn-showcase-body">
          <LiveCapsule
            ariaLabel={t("web.public.home.showcaseLiveCaption")}
            source={t("web.public.home.showcaseLiveSource")}
            sourceGlyph="van"
            reference="BB-1042"
            state={{ kind: "live", label: t("web.public.home.showcaseLiveStatus") }}
            clocks={{
              main: { value: "09:10–09:20", zoneLabel: t("web.public.home.showcaseLiveSiteZone") },
              own: { value: "08:10–08:20", zoneLabel: t("web.public.home.showcaseLiveViewerZone") },
            }}
            provenance={t("web.public.home.showcaseLiveProvenance")}
            stageLine={{
              stages,
              currentId: "on-the-way",
              ariaLabel: t("web.public.home.showcaseLiveStatus"),
              fractionToNext: 0.45,
              labelAll: true,
            }}
            size="hero"
          />

          <div className="bb-card">
            <CrewDots
              status="on-the-way"
              statusLabel={t("web.public.home.showcaseCrewStatus")}
              people={[
                { id: "m1", name: "Mateo Ruiz", initials: "MR", role: t("web.public.home.showcaseChatRole"), tone: "b" },
                { id: "m2", name: "Diego Torres", initials: "DT", role: "Carpentry", tone: "a" },
              ]}
            />
          </div>
        </div>
      )}

      {tab === "chat" && (
        <div id="hero-panel-chat" role="tabpanel" aria-labelledby="hero-tab-chat" className="pn-showcase-body">
          <div className="bb-card space-y-4">
            <TwinBubble
              originalShown
              author={{ name: "Mateo Ruiz", role: t("web.public.home.showcaseChatRole") }}
              time="08:52"
              original={{
                text: "Ya llevamos los rodamientos de repuesto en la furgoneta. Llegada prevista entre las 09:10 y las 09:20.",
                lang: "es",
              }}
              reading={{
                state: "translated",
                translationLabel: t("web.public.home.showcaseChatLabel"),
                originalLabel: t("web.public.home.showcaseChatOrigLabel"),
                passage: {
                  text: t("web.public.home.showcaseChatTranslation"),
                  lang: locale,
                },
              }}
            />

            <Stamp
              kind="decision"
              title={t("web.public.home.showcaseChatStampTitle")}
              actor={{ name: "Claire Martin", role: t("web.public.home.showcaseChatStampActor") }}
              time="Mon 08:20"
            />
          </div>
        </div>
      )}

      {tab === "quote" && (
        <div id="hero-panel-quote" role="tabpanel" aria-labelledby="hero-tab-quote" className="pn-showcase-body">
          <div className="bb-card space-y-4">
            <div className="bb-card-heading">
              <div>
                <p className="text-section-title">{t("web.public.home.showcaseQuoteTitle")}</p>
                <p className="text-supporting text-muted">BB-1042 · Reformas Ruiz</p>
              </div>
              <Badge label={t("web.public.home.showcaseQuoteBadge")} tone="success" />
            </div>

            <div className="bb-inset-list">
              <div className="bb-detail-row">
                <span>{t("web.public.home.showcaseQuoteLine1")}</span>
                <strong className="tabular-nums">€160.00</strong>
              </div>
              <div className="bb-detail-row">
                <span>{t("web.public.home.showcaseQuoteLine2")}</span>
                <strong className="tabular-nums">€80.00</strong>
              </div>
              <div className="bb-detail-row">
                <strong>{t("web.public.home.showcaseQuoteTotal")}</strong>
                <strong className="tabular-nums">€240.00</strong>
              </div>
            </div>

            <p className="text-supporting text-muted">{t("web.public.home.showcaseQuoteNote")}</p>
          </div>
        </div>
      )}

      <div className="pn-showcase-caption">
        <span>{t("web.public.home.showcaseLiveCaption")}</span>
        <span className="tabular-nums">Europe/Madrid</span>
      </div>
    </aside>
  );
}
