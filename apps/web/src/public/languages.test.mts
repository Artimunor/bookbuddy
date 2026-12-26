import { enabledLocales } from "@plannearby/i18n/locales";
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, MemoryRouter, StaticRouterProvider } from "react-router";
import { routes } from "../entry/routes";
import { FlagIcon } from "./flags";
import { Picker } from "../ui/picker";
import { appLanguages } from "./languages";

test("every enabled EU and EFTA locale renders a non-empty inline SVG flag", () => {
  expect(enabledLocales).toHaveLength(27);
  for (const entry of enabledLocales) {
    const svg = renderToStaticMarkup(createElement(FlagIcon, { code: entry.flag }));
    expect(svg).toContain("<svg");
    expect(svg).toContain(`pn-flag-${entry.flag}-`);
    expect(svg).toContain("fill=");
  }
});

test("the closed header picker displays only the selected language flag with accessible attributes", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(Picker, {
        compact: true,
        value: "pt-PT",
        label: "Idioma",
        options: appLanguages,
        hrefFor: (tag: string) => `/${tag}/`,
      }),
    ),
  );
  const triggerMatch = /<button[^>]*class="bb-picker-trigger"[^>]*>([\s\S]*?)<\/button>/.exec(html);
  expect(triggerMatch).not.toBeNull();
  const triggerInner = triggerMatch![1]!;
  expect(triggerInner).toContain("pn-flag-PT-");
  expect(triggerInner.replace(/<[^>]+>/g, "").trim()).toBe("");
  expect(html).toContain('aria-label="Idioma: Português"');
  expect(html).toContain('aria-haspopup="menu"');
  expect(html).toContain('aria-expanded="false"');
});

test("public layout renders flag dropdown in header and all 27 EU and EFTA languages with flags in footer", async () => {
  const { dataRoutes, query } = createStaticHandler(routes);
  const context = await query(new Request("https://plannearby.com/de-CH/"));
  if (context instanceof Response) throw new Error("Unexpected redirect");
  const router = createStaticRouter(dataRoutes, context);
  const html = renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));

  expect(html).toContain('class="bb-picker-trigger"');
  expect(html).toContain("pn-flag-CH-");
  for (const entry of enabledLocales) {
    expect(html).toContain(`href="/${entry.tag}/"`);
    expect(html).toContain(entry.autonym);
  }
});
