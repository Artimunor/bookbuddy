import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { routes } from "../../entry/routes";

async function renderPath(pathname: string): Promise<string> {
  const { dataRoutes, query } = createStaticHandler(routes);
  const context = await query(new Request(`https://plannearby.com${pathname}`));
  if (context instanceof Response) throw new Error(`Unexpected redirect for ${pathname}`);
  expect(context.statusCode).toBe(200);
  const router = createStaticRouter(dataRoutes, context);
  return renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));
}

test("localized landing pages render full hero, live preview, deck link, and auth CTAs", async () => {
  const enHtml = await renderPath("/en/");
  expect(enHtml).toContain("Local repairs, coordinated live");
  expect(enHtml).toContain('href="/en/deck"');
  expect(enHtml).toContain('href="/portal/register"');
  expect(enHtml).toContain('href="/portal/sign-in"');
  expect(enHtml).toContain("BB-1042");

  const ptHtml = await renderPath("/pt-PT/");
  expect(ptHtml).toContain("Reparações locais, coordenadas em direto");
  expect(ptHtml).toContain('href="/pt-PT/deck"');
  expect(ptHtml).toContain('href="/portal/register"');
});
