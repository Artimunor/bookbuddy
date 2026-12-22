import type { Filters } from "./Filters";
import type { Market, WorkerType } from "./query";

export type MarketView = { market: Market; workerType: WorkerType; filters: Filters };

// Memory only: a search is not a draft, and it must not outlive the app or reach another account or context.
const views = new Map<string, MarketView>();

export function recallView(scope: string, defaults: MarketView, canSeeMine: boolean): MarketView {
  const view = views.get(scope);
  if (!view) return defaults;
  return !canSeeMine && view.market === "mine" ? { ...view, market: defaults.market } : view;
}

export function rememberView(scope: string, view: MarketView) {
  views.set(scope, view);
}
