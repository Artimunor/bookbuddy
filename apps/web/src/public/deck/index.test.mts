import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { routes } from "../../entry/routes";
import { DECK_SLIDE_COUNT, MARKET_SCORECARD, parseSlideParam } from "./data";

async function renderPath(pathname: string): Promise<string> {
  const { dataRoutes, query } = createStaticHandler(routes);
  const context = await query(new Request(`https://plannearby.com${pathname}`));
  if (context instanceof Response) throw new Error(`Unexpected redirect for ${pathname}`);
  expect(context.statusCode).toBe(200);
  const router = createStaticRouter(dataRoutes, context);
  return renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));
}

test("parseSlideParam clamps invalid, underflow, and overflow values cleanly", () => {
  expect(parseSlideParam(null)).toBe(0);
  expect(parseSlideParam("abc")).toBe(0);
  expect(parseSlideParam("0")).toBe(0);
  expect(parseSlideParam("1")).toBe(0);
  expect(parseSlideParam("6")).toBe(5);
  expect(parseSlideParam("99")).toBe(DECK_SLIDE_COUNT - 1);
});

test("market scorecard contains all 12 ranked European operating areas in descending order", () => {
  expect(MARKET_SCORECARD).toHaveLength(12);
  expect(MARKET_SCORECARD[0]?.region).toContain("Costa Blanca");
  expect(MARKET_SCORECARD[0]?.score).toBe(89);
  for (let i = 1; i < MARKET_SCORECARD.length; i++) {
    expect(MARKET_SCORECARD[i]!.score).toBeLessThanOrEqual(MARKET_SCORECARD[i - 1]!.score);
  }
});

test("localized /deck pages prerender all 12 slides and live app links in en and pt-PT", async () => {
  const enHtml = await renderPath("/en/deck");
  expect(enHtml).toContain("Commercial Deck");
  expect(enHtml).toContain("Costa Blanca (Alicante)");
  expect(enHtml).toContain("€25 + VAT / job");
  expect(enHtml).toContain("Platform Work Directive");
  expect(enHtml).toContain('href="/portal/sign-in"');
  expect(enHtml).toContain('id="slide-next-steps"');

  const ptHtml = await renderPath("/pt-PT/deck");
  expect(ptHtml).toContain("Apresentação Comercial");
  expect(ptHtml).toContain("€25 + IVA / trabalho");
  expect(ptHtml).toContain('href="/portal/register"');
});

test("deck toolbar omits duplicate Open app link already present in the sticky header", async () => {
  const enHtml = await renderPath("/en/deck");
  const toolbarMatch = enHtml.match(/<div class="pn-deck-toolbar">[\s\S]*?<div class="pn-deck-progress"/);
  expect(toolbarMatch).not.toBeNull();
  expect(toolbarMatch![0]).not.toContain('href="/portal/');
  expect(toolbarMatch![0]).not.toContain("Open app");
});
