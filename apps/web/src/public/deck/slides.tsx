import type { LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { localizedPath } from "../../entry/public-paths";
import { BrandMark } from "../brand";
import { COMPETITOR_MATRIX, EXPANSION_SEQUENCE, MARKET_SCORECARD } from "./data";

export interface SlideDefinition {
  id: string;
  number: string;
  tocTitle: string;
  isCover?: boolean;
  render: (controls: { goTo: (index: number) => void; printDeck: () => void }) => ReactNode;
}

export function buildDeckSlides(locale: LocaleTag): SlideDefinition[] {
  const { t } = createWebTranslator(locale);

  const scorecardEvidence = {
    1: t("web.public.deck.s6Evidence1"),
    2: t("web.public.deck.s6Evidence2"),
    3: t("web.public.deck.s6Evidence3"),
    4: t("web.public.deck.s6Evidence4"),
    5: t("web.public.deck.s6Evidence5"),
    6: t("web.public.deck.s6Evidence6"),
    7: t("web.public.deck.s6Evidence7"),
    8: t("web.public.deck.s6Evidence8"),
    9: t("web.public.deck.s6Evidence9"),
    10: t("web.public.deck.s6Evidence10"),
    11: t("web.public.deck.s6Evidence11"),
    12: t("web.public.deck.s6Evidence12"),
  };

  const rowTitles = {
    row1: t("web.public.deck.s7Row1"),
    row2: t("web.public.deck.s7Row2"),
    row3: t("web.public.deck.s7Row3"),
    row4: t("web.public.deck.s7Row4"),
    row5: t("web.public.deck.s7Row5"),
  };

  const capNd = t("web.public.deck.s7CapNd");
  const competitorCells = {
    row1: {
      booking: t("web.public.deck.s7R1Booking"),
      foreman: capNd,
      translation: capNd,
      cover: capNd,
    },
    row2: {
      booking: t("web.public.deck.s7R2Booking"),
      foreman: t("web.public.deck.s7R2Foreman"),
      translation: t("web.public.deck.s7R2Lang"),
      cover: t("web.public.deck.s7R2Cover"),
    },
    row3: {
      booking: t("web.public.deck.s7R3Booking"),
      foreman: t("web.public.deck.s7R3Foreman"),
      translation: t("web.public.deck.s7R3Lang"),
      cover: t("web.public.deck.s7R3Cover"),
    },
    row4: {
      booking: t("web.public.deck.s7R4Booking"),
      foreman: t("web.public.deck.s7R4Foreman"),
      translation: t("web.public.deck.s7R4Lang"),
      cover: t("web.public.deck.s7R4Cover"),
    },
    row5: {
      booking: t("web.public.deck.s7R5Booking"),
      foreman: t("web.public.deck.s7R5Foreman"),
      translation: t("web.public.deck.s7R5Lang"),
      cover: t("web.public.deck.s7R5Cover"),
    },
  };

  const expansionCopy = {
    1: { market: t("web.public.deck.s10Step1Market"), gate: t("web.public.deck.s10Step1Gate") },
    2: { market: t("web.public.deck.s10Step2Market"), gate: t("web.public.deck.s10Step2Gate") },
    3: { market: t("web.public.deck.s10Step3Market"), gate: t("web.public.deck.s10Step3Gate") },
    4: { market: t("web.public.deck.s10Step4Market"), gate: t("web.public.deck.s10Step4Gate") },
    5: { market: t("web.public.deck.s10Step5Market"), gate: t("web.public.deck.s10Step5Gate") },
    6: { market: t("web.public.deck.s10Step6Market"), gate: t("web.public.deck.s10Step6Gate") },
  };

  return [
    {
      id: "cover",
      number: "01",
      tocTitle: t("web.public.deck.s1Toc"),
      isCover: true,
      render: ({ goTo }) => (
        <>
          <div className="pn-slide-header">
            <div className="flex items-center gap-3">
              <BrandMark size={40} />
              <span className="pn-eyebrow pn-eyebrow--night">
                <span className="pn-live-dot" aria-hidden="true" />
                {t("web.public.deck.badge")}
              </span>
            </div>
            <span className="tabular-nums text-supporting font-bold opacity-80">01 / 12</span>
          </div>

          <div className="pn-slide-body py-6">
            <h1 className="pn-h1">{t("web.public.deck.s1Title")}</h1>
            <p className="text-xl leading-relaxed max-w-3xl" style={{ color: "#CEE4DB" }}>
              {t("web.public.deck.s1Subtitle")}
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.deck.s1Meta1")}</span>
              <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.deck.s1Meta2")}</span>
              <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.deck.s1Meta3")}</span>
            </div>
            <div className="flex flex-wrap gap-3 pt-4">
              <button type="button" className="pn-btn pn-btn--live pn-btn--lg" onClick={() => goTo(1)}>
                {t("web.public.deck.s1Start")}
              </button>
              <Link to="/portal/sign-in" className="pn-btn pn-btn--on-night pn-btn--lg">
                {t("web.public.nav.openApp")}
              </Link>
            </div>
          </div>

          <div className="pn-slide-footer">
            <span>plannearby.com/deck</span>
            <span>{t("web.public.deck.keyboardHint")}</span>
          </div>
        </>
      ),
    },
    {
      id: "problem",
      number: "02",
      tocTitle: t("web.public.deck.s2Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s2Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">02 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s2Title")}</h2>
            <p className="pn-lead">{t("web.public.deck.s2Lead")}</p>
            <div className="pn-grid-3">
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s2Stat1Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s2Stat1Label")}</p>
              </div>
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s2Stat2Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s2Stat2Label")}</p>
              </div>
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s2Stat3Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s2Stat3Label")}</p>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>{t("web.public.deck.s2Note")}</span>
          </div>
        </>
      ),
    },
    {
      id: "solution",
      number: "03",
      tocTitle: t("web.public.deck.s3Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s3Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">03 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s3Title")}</h2>
            <div className="pn-grid-3">
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s3Col1Title")}</h3>
                <ul className="pn-bullet-list text-supporting">
                  <li>{t("web.public.deck.s3Col1B1")}</li>
                  <li>{t("web.public.deck.s3Col1B2")}</li>
                  <li>{t("web.public.deck.s3Col1B3")}</li>
                </ul>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s3Col2Title")}</h3>
                <ul className="pn-bullet-list text-supporting">
                  <li>{t("web.public.deck.s3Col2B1")}</li>
                  <li>{t("web.public.deck.s3Col2B2")}</li>
                  <li>{t("web.public.deck.s3Col2B3")}</li>
                </ul>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s3Col3Title")}</h3>
                <ul className="pn-bullet-list text-supporting">
                  <li>{t("web.public.deck.s3Col3B1")}</li>
                  <li>{t("web.public.deck.s3Col3B2")}</li>
                  <li>{t("web.public.deck.s3Col3B3")}</li>
                </ul>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Beacon Design System · Light, Dark &amp; 64px Field Mode</span>
          </div>
        </>
      ),
    },
    {
      id: "architecture",
      number: "04",
      tocTitle: t("web.public.deck.s4Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s4Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">04 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s4Title")}</h2>
            <p className="pn-lead">{t("web.public.deck.s4Lead")}</p>
            <div className="pn-grid-3">
              <div className="pn-panel">
                <span className="pn-chip pn-chip--live">apps/*</span>
                <h3 className="pn-h3">{t("web.public.deck.s4Card1Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s4Card1Body")}</p>
              </div>
              <div className="pn-panel">
                <span className="pn-chip">packages/*</span>
                <h3 className="pn-h3">{t("web.public.deck.s4Card2Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s4Card2Body")}</p>
              </div>
              <div className="pn-panel">
                <span className="pn-chip">Cloudflare Edge</span>
                <h3 className="pn-h3">{t("web.public.deck.s4Card3Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s4Card3Body")}</p>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>73 construction surfaces + 8 later-category session surfaces specified &amp; built</span>
            <Link to="/portal/sign-in" className="font-bold text-brand-ink underline underline-offset-4">
              {t("web.public.nav.openApp")} →
            </Link>
          </div>
        </>
      ),
    },
    {
      id: "market",
      number: "05",
      tocTitle: t("web.public.deck.s5Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s5Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">05 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s5Title")}</h2>
            <p className="pn-lead">{t("web.public.deck.s5Lead")}</p>
            <div className="pn-grid-2">
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s5Kpi1Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s5Kpi1Label")}</p>
              </div>
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s5Kpi2Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s5Kpi2Label")}</p>
              </div>
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s5Kpi3Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s5Kpi3Label")}</p>
              </div>
              <div className="pn-stat-card">
                <span className="pn-stat-val">{t("web.public.deck.s5Kpi4Val")}</span>
                <p className="text-supporting pn-muted">{t("web.public.deck.s5Kpi4Label")}</p>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>{t("web.public.deck.s5Footnote")}</span>
          </div>
        </>
      ),
    },
    {
      id: "scorecard",
      number: "06",
      tocTitle: t("web.public.deck.s6Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s6Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">06 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s6Title")}</h2>
            <p className="text-supporting pn-muted">{t("web.public.deck.s6Lead")}</p>
            <div className="pn-score-list">
              {MARKET_SCORECARD.map((row) => (
                <div key={row.region} className={`pn-score-row${row.highlight ? " is-top" : ""}`}>
                  <div>
                    <div className="font-bold text-sm">
                      #{row.rank} · {row.region} <span className="text-muted font-normal">({row.country})</span>
                    </div>
                    <div className="text-caption pn-muted">{scorecardEvidence[row.id]}</div>
                  </div>
                  <div className="pn-score-track" role="img" aria-label={`${row.region}: ${row.score} / 100`}>
                    <div className="pn-score-fill" style={{ inlineSize: `${row.score}%` }} />
                  </div>
                  <span className="pn-score-num">{row.score}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>{t("web.public.deck.s6Footnote")}</span>
          </div>
        </>
      ),
    },
    {
      id: "competition",
      number: "07",
      tocTitle: t("web.public.deck.s7Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s7Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">07 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s7Title")}</h2>
            <p className="pn-lead">{t("web.public.deck.s7Lead")}</p>
            <div className="pn-table-wrap">
              <table className="pn-table">
                <thead>
                  <tr>
                    <th scope="col">{t("web.public.deck.s7ColPlayer")}</th>
                    <th scope="col">{t("web.public.deck.s7ColBooking")}</th>
                    <th scope="col">{t("web.public.deck.s7ColForeman")}</th>
                    <th scope="col">{t("web.public.deck.s7ColLang")}</th>
                    <th scope="col">{t("web.public.deck.s7ColCover")}</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPETITOR_MATRIX.map((row) => (
                    <tr key={row.key} className={row.highlight ? "is-highlight" : undefined}>
                      <td>{rowTitles[row.key]}</td>
                      <td><span className={`pn-cap pn-cap--${row.booking}`}>{competitorCells[row.key].booking}</span></td>
                      <td><span className={`pn-cap pn-cap--${row.foreman}`}>{competitorCells[row.key].foreman}</span></td>
                      <td><span className={`pn-cap pn-cap--${row.translation}`}>{competitorCells[row.key].translation}</span></td>
                      <td><span className={`pn-cap pn-cap--${row.cover}`}>{competitorCells[row.key].cover}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>{t("web.public.deck.s7Footnote")}</span>
          </div>
        </>
      ),
    },
    {
      id: "business-model",
      number: "08",
      tocTitle: t("web.public.deck.s8Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s8Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">08 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s8Title")}</h2>
            <div className="pn-grid-2">
              <div className="pn-panel">
                <span className="pn-chip pn-chip--live">{t("web.public.deck.s8Phase1Tag")}</span>
                <div className="pn-stat-val">{t("web.public.deck.s8Phase1Val")}</div>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s8Phase1Body")}</p>
              </div>
              <div className="pn-panel">
                <span className="pn-chip">{t("web.public.deck.s8Phase2Tag")}</span>
                <div className="pn-stat-val">{t("web.public.deck.s8Phase2Val")}</div>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s8Phase2Body")}</p>
              </div>
            </div>
            <div className="pn-panel pn-panel--night">
              <h3 className="pn-h3">{t("web.public.deck.s8GateTitle")}</h3>
              <p className="pn-muted leading-relaxed">{t("web.public.deck.s8GateBody")}</p>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Disclosed coordinator · Provider invoices customer directly · Separate monthly provider fee invoice</span>
          </div>
        </>
      ),
    },
    {
      id: "gtm",
      number: "09",
      tocTitle: t("web.public.deck.s9Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s9Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">09 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s9Title")}</h2>
            <div className="pn-grid-2">
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s9S1Title")}</h3>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s9S1Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s9S2Title")}</h3>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s9S2Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s9S3Title")}</h3>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s9S3Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s9S4Title")}</h3>
                <p className="pn-muted leading-relaxed">{t("web.public.deck.s9S4Body")}</p>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Supply-led cold start · Zero paid consumer ad burn before local reliability is proved</span>
          </div>
        </>
      ),
    },
    {
      id: "expansion",
      number: "10",
      tocTitle: t("web.public.deck.s10Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s10Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">10 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s10Title")}</h2>
            <div className="pn-grid-2">
              <div className="space-y-3">
                <p className="text-supporting font-bold">{t("web.public.deck.s10GeoLabel")}</p>
                <ol className="pn-geo-list">
                  {EXPANSION_SEQUENCE.map((stage) => (
                    <li key={stage.step} className="pn-geo-item">
                      <span className="pn-step-num">{stage.step}</span>
                      <div>
                        <p className="font-bold text-sm">{expansionCopy[stage.id].market}</p>
                        <p className="text-caption pn-muted">{expansionCopy[stage.id].gate}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="pn-panel">
                <p className="text-supporting font-bold">{t("web.public.deck.s10CatLabel")}</p>
                <ul className="pn-bullet-list text-supporting">
                  <li>{t("web.public.deck.s10Cat1")}</li>
                  <li>{t("web.public.deck.s10Cat2")}</li>
                  <li>{t("web.public.deck.s10Cat3")}</li>
                  <li>{t("web.public.deck.s10Cat4")}</li>
                </ul>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Recommended sequence · Not a claim that licences or supply transfer automatically across borders</span>
          </div>
        </>
      ),
    },
    {
      id: "compliance",
      number: "11",
      tocTitle: t("web.public.deck.s11Toc"),
      render: () => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow">{t("web.public.deck.s11Toc")}</span>
            <span className="tabular-nums text-supporting font-bold text-muted">11 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s11Title")}</h2>
            <div className="pn-grid-2">
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s11R1Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s11R1Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s11R2Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s11R2Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s11R3Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s11R3Body")}</p>
              </div>
              <div className="pn-panel">
                <h3 className="pn-h3">{t("web.public.deck.s11R4Title")}</h3>
                <p className="text-supporting pn-muted leading-relaxed">{t("web.public.deck.s11R4Body")}</p>
              </div>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Operating design principles · Local legal counsel reviews final market contracts before live launch</span>
          </div>
        </>
      ),
    },
    {
      id: "next-steps",
      number: "12",
      tocTitle: t("web.public.deck.s12Toc"),
      isCover: true,
      render: ({ printDeck }) => (
        <>
          <div className="pn-slide-header">
            <span className="pn-eyebrow pn-eyebrow--night">
              <span className="pn-live-dot" aria-hidden="true" />
              {t("web.public.deck.s12Toc")}
            </span>
            <span className="tabular-nums text-supporting font-bold opacity-80">12 / 12</span>
          </div>
          <div className="pn-slide-body">
            <h2 className="pn-h2">{t("web.public.deck.s12Title")}</h2>
            <p className="text-lg leading-relaxed max-w-3xl" style={{ color: "#CEE4DB" }}>
              {t("web.public.deck.s12Lead")}
            </p>
            <div className="pn-grid-2">
              <div className="pn-deck-kpi">
                <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.deck.s12M1Title")}</span>
                <p className="mt-2 text-supporting leading-relaxed" style={{ color: "#D4EAE1" }}>
                  {t("web.public.deck.s12M1Body")}
                </p>
              </div>
              <div className="pn-deck-kpi">
                <span className="pn-eyebrow pn-eyebrow--night">{t("web.public.deck.s12M2Title")}</span>
                <p className="mt-2 text-supporting leading-relaxed" style={{ color: "#D4EAE1" }}>
                  {t("web.public.deck.s12M2Body")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-4">
              <Link to="/portal/register" className="pn-btn pn-btn--live pn-btn--lg">
                {t("web.public.deck.s12CtaApp")}
              </Link>
              <Link to="/portal/help" className="pn-btn pn-btn--on-night pn-btn--lg">
                {t("web.public.deck.s12CtaContact")}
              </Link>
              <Link to={localizedPath(locale, "/")} className="pn-btn pn-btn--on-night pn-btn--lg">
                {t("web.public.nav.home")}
              </Link>
              <button type="button" className="pn-btn pn-btn--on-night pn-btn--lg" onClick={printDeck}>
                {t("web.public.deck.print")}
              </button>
            </div>
          </div>
          <div className="pn-slide-footer">
            <span>Plan Nearby · plannearby.com</span>
            <span>Web Portal · iOS · Android</span>
          </div>
        </>
      ),
    },
  ];
}
