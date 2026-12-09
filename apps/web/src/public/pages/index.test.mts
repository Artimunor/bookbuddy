import { enabledLocales } from "@plannearby/i18n/locales";
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { localizedPath, publicPaths } from "../../entry/public-paths";
import { routes } from "../../entry/routes";

test("every public path prerenders complete semantic content with an <h1> in all enabled locales", async () => {
  const { dataRoutes, query } = createStaticHandler(routes);
  for (const { tag } of enabledLocales) {
    for (const path of publicPaths) {
      const pathname = localizedPath(tag, path);
      const context = await query(new Request(`https://plannearby.com${pathname}`));
      if (context instanceof Response) throw new Error(`Unexpected redirect for ${pathname}`);
      expect(context.statusCode).toBe(200);
      const router = createStaticRouter(dataRoutes, context);
      const html = renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));
      expect(html).toContain("<h1");
      expect(html).toContain("Plan Nearby");
      expect(html).toContain('href="/portal/sign-in"');
    }
  }
});
