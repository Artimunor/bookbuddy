export interface MarketScoreRow {
  rank: string;
  region: string;
  country: string;
  score: number;
  highlight?: boolean;
  evidenceEn: string;
  evidencePt: string;
}

export const MARKET_SCORECARD: readonly MarketScoreRow[] = [
  {
    rank: "1",
    region: "Costa Blanca (Alicante)",
    country: "ES",
    score: 89,
    highlight: true,
    evidenceEn: "43.8% foreign purchases (2024) · 32.6M nights",
    evidencePt: "43,8% compras estrangeiras (2024) · 32,6M dormidas",
  },
  {
    rank: "2",
    region: "Costa del Sol (Málaga)",
    country: "ES",
    score: 88,
    highlight: true,
    evidenceEn: "32.4% foreign purchases (2024) · 30.5M nights",
    evidencePt: "32,4% compras estrangeiras (2024) · 30,5M dormidas",
  },
  {
    rank: "3",
    region: "Mallorca (Balearics)",
    country: "ES",
    score: 85,
    evidenceEn: "32.6% Balearics purchases · 55.3M island nights",
    evidencePt: "32,6% Baleares · 55,3M dormidas na ilha",
  },
  {
    rank: "4",
    region: "Tenerife (Canaries)",
    country: "ES",
    score: 80,
    evidenceEn: "33.1% SC de Tenerife · 35.8M year-round nights",
    evidencePt: "33,1% SC de Tenerife · 35,8M dormidas anuais",
  },
  {
    rank: "=5",
    region: "Algarve",
    country: "PT",
    score: 78,
    evidenceEn: "29.9% of Portugal’s non-resident purchases (2023)",
    evidencePt: "29,9% das compras de não residentes em PT (2023)",
  },
  {
    rank: "=5",
    region: "French Riviera / Provence",
    country: "FR",
    score: 78,
    evidenceEn: "3.73M French second homes (Jan 2024)",
    evidencePt: "3,73M segundas habitações em França (jan 2024)",
  },
  {
    rank: "7",
    region: "Lisbon / Cascais",
    country: "PT",
    score: 77,
    evidenceEn: "33% non-resident share in Lisbon rehab area (2023)",
    evidencePt: "33% não residentes na zona de reabilitação (2023)",
  },
  {
    rank: "8",
    region: "Istria",
    country: "HR",
    score: 73,
    evidenceEn: "132.4k nights/1,000 residents · DE/SI channels",
    evidencePt: "132,4k dormidas/1.000 hab. · canais DE/SI",
  },
  {
    rank: "=9",
    region: "Paphos / Limassol",
    country: "CY",
    score: 71,
    evidenceEn: "6,228 foreign contracts (2024) · common English",
    evidencePt: "6.228 contratos estrangeiros (2024) · inglês comum",
  },
  {
    rank: "=9",
    region: "Berlin (Foreman SaaS)",
    country: "DE",
    score: 71,
    evidenceEn: "36% building-trade migration history · 24.4% foreign",
    evidencePt: "36% histórico migratório na obra · 24,4% estrangeiros",
  },
  {
    rank: "11",
    region: "Tuscany / Umbria",
    country: "IT",
    score: 70,
    evidenceEn: "Language fit · -22% national redevelopment (2024)",
    evidencePt: "Barreira linguística · -22% reabilitação nacional",
  },
  {
    rank: "12",
    region: "Crete",
    country: "GR",
    score: 65,
    evidenceEn: "Tourism overlap · dispersed island catchments",
    evidencePt: "Turismo forte · logística insular dispersa",
  },
];

export interface ExpansionStage {
  step: string;
  marketEn: string;
  marketPt: string;
  gateEn: string;
  gatePt: string;
}

export const EXPANSION_SEQUENCE: readonly ExpansionStage[] = [
  {
    step: "01",
    marketEn: "One Costa Blanca cluster",
    marketPt: "Um polo na Costa Blanca",
    gateEn: "Prove ~5 compliant trade firms & repeat paid jobs",
    gatePt: "Validar ~5 empresas conformes e repetição paga",
  },
  {
    step: "02",
    marketEn: "One Costa del Sol cluster",
    marketPt: "Um polo na Costa del Sol",
    gateEn: "Replicate inside Spain without manual founder triage",
    gatePt: "Replicar em Espanha sem triagem manual fundadora",
  },
  {
    step: "03",
    marketEn: "Mallorca or Tenerife",
    marketPt: "Maiorca ou Tenerife",
    gateEn: "Validate single-island seasonality & dedicated supply",
    gatePt: "Validar sazonalidade insular e oferta dedicada",
  },
  {
    step: "04",
    marketEn: "Algarve, Portugal",
    marketPt: "Algarve, Portugal",
    gateEn: "First new language & IMPIC licensing (pt-PT UI ready)",
    gatePt: "Novo sistema legal IMPIC (UI pt-PT já disponível)",
  },
  {
    step: "05",
    marketEn: "Lisbon / Cascais",
    marketPt: "Lisboa / Cascais",
    gateEn: "Year-round urban rehabilitation & manager channel",
    gatePt: "Reabilitação urbana anual e gestores de imóveis",
  },
  {
    step: "06",
    marketEn: "Riviera/Istria or DACH Foreman SaaS",
    marketPt: "Riviera/Ístria ou DACH Foreman SaaS",
    gateEn: "Fork into whichever unit-economics model wins",
    gatePt: "Escolher o modelo com melhor margem validada",
  },
];

export type CapabilityState = "yes" | "part" | "nd";

export interface CompetitorRow {
  key: "row1" | "row2" | "row3" | "row4" | "row5";
  highlight?: boolean;
  booking: { state: CapabilityState; en: string; pt: string };
  foreman: { state: CapabilityState; en: string; pt: string };
  translation: { state: CapabilityState; en: string; pt: string };
  cover: { state: CapabilityState; en: string; pt: string };
}

export const COMPETITOR_MATRIX: readonly CompetitorRow[] = [
  {
    key: "row1",
    booking: { state: "part", en: "Leads only", pt: "Só leads" },
    foreman: { state: "nd", en: "ND", pt: "ND" },
    translation: { state: "nd", en: "ND", pt: "ND" },
    cover: { state: "nd", en: "ND", pt: "ND" },
  },
  {
    key: "row2",
    booking: { state: "part", en: "Jobber self-book", pt: "Jobber auto-reserva" },
    foreman: { state: "yes", en: "Site / team tools", pt: "Gestão de equipa" },
    translation: { state: "part", en: "UI / defect text", pt: "UI / texto defeitos" },
    cover: { state: "part", en: "Reassign only", pt: "Só reatribuição" },
  },
  {
    key: "row3",
    booking: { state: "nd", en: "B2B shifts", pt: "Turnos B2B" },
    foreman: { state: "yes", en: "Internal rosters", pt: "Escalas internas" },
    translation: { state: "part", en: "Connecteam chat", pt: "Chat Connecteam" },
    cover: { state: "yes", en: "Swaps / staffing", pt: "Trocas / ETT" },
  },
  {
    key: "row4",
    booking: { state: "yes", en: "Consumer slots", pt: "Sessões consumo" },
    foreman: { state: "part", en: "Co-hosts / staff", pt: "Coanfitriões" },
    translation: { state: "yes", en: "Airbnb messages", pt: "Mensagens Airbnb" },
    cover: { state: "part", en: "Own staff only", pt: "Só equipa própria" },
  },
  {
    key: "row5",
    highlight: true,
    booking: { state: "yes", en: "Versioned quote → visit", pt: "Orçamento → visita" },
    foreman: { state: "yes", en: "Foreman + Field Mode", pt: "Encarregado + Obra" },
    translation: { state: "yes", en: "Twin-bubble + original", pt: "Bilingue + original" },
    cover: { state: "yes", en: "Own-team cover ladder", pt: "Cobertura equipa própria" },
  },
];

export const DECK_SLIDE_COUNT = 12;

export function parseSlideParam(raw: string | null): number {
  if (!raw) return 0;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num)) return 0;
  return Math.min(DECK_SLIDE_COUNT - 1, Math.max(0, num - 1));
}
