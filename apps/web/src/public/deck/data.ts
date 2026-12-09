export interface MarketScoreRow {
  id: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
  rank: string;
  region: string;
  country: string;
  score: number;
  highlight?: boolean;
}

export const MARKET_SCORECARD: readonly MarketScoreRow[] = [
  { id: 1, rank: "1", region: "Costa Blanca (Alicante)", country: "ES", score: 89, highlight: true },
  { id: 2, rank: "2", region: "Costa del Sol (Málaga)", country: "ES", score: 88, highlight: true },
  { id: 3, rank: "3", region: "Mallorca (Balearics)", country: "ES", score: 85 },
  { id: 4, rank: "4", region: "Tenerife (Canaries)", country: "ES", score: 80 },
  { id: 5, rank: "=5", region: "Algarve", country: "PT", score: 78 },
  { id: 6, rank: "=5", region: "French Riviera / Provence", country: "FR", score: 78 },
  { id: 7, rank: "7", region: "Lisbon / Cascais", country: "PT", score: 77 },
  { id: 8, rank: "8", region: "Istria", country: "HR", score: 73 },
  { id: 9, rank: "=9", region: "Paphos / Limassol", country: "CY", score: 71 },
  { id: 10, rank: "=9", region: "Berlin (Foreman SaaS)", country: "DE", score: 71 },
  { id: 11, rank: "11", region: "Tuscany / Umbria", country: "IT", score: 70 },
  { id: 12, rank: "12", region: "Crete", country: "GR", score: 65 },
];

export interface ExpansionStage {
  id: 1 | 2 | 3 | 4 | 5 | 6;
  step: string;
}

export const EXPANSION_SEQUENCE: readonly ExpansionStage[] = [
  { id: 1, step: "01" },
  { id: 2, step: "02" },
  { id: 3, step: "03" },
  { id: 4, step: "04" },
  { id: 5, step: "05" },
  { id: 6, step: "06" },
];

export type CapabilityState = "yes" | "part" | "nd";

export interface CompetitorRow {
  key: "row1" | "row2" | "row3" | "row4" | "row5";
  highlight?: boolean;
  booking: CapabilityState;
  foreman: CapabilityState;
  translation: CapabilityState;
  cover: CapabilityState;
}

export const COMPETITOR_MATRIX: readonly CompetitorRow[] = [
  { key: "row1", booking: "part", foreman: "nd", translation: "nd", cover: "nd" },
  { key: "row2", booking: "part", foreman: "yes", translation: "part", cover: "part" },
  { key: "row3", booking: "nd", foreman: "yes", translation: "part", cover: "yes" },
  { key: "row4", booking: "yes", foreman: "part", translation: "yes", cover: "part" },
  { key: "row5", highlight: true, booking: "yes", foreman: "yes", translation: "yes", cover: "yes" },
];

export const DECK_SLIDE_COUNT = 12;

export function parseSlideParam(raw: string | null): number {
  if (!raw) return 0;
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num)) return 0;
  return Math.min(DECK_SLIDE_COUNT - 1, Math.max(0, num - 1));
}
