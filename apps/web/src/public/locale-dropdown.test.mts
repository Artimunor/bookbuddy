import { enabledLocales } from "@plannearby/i18n/locales";
import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, MemoryRouter, StaticRouterProvider } from "react-router";
import { routes } from "../entry/routes";
import { FlagIcon } from "./flags";
import { appLanguages, LocaleDropdown } from "./LocaleDropdown";

test("every enabled EU and EFTA locale renders a non-empty inline SVG flag", () => {
  expect(enabledLocales).toHaveLength(27);
  for (const entry of enabledLocales) {
    const svg = renderToStaticMarkup(createElement(FlagIcon, { code: entry.flag }));
    expect(svg).toContain("<svg");
    expect(svg).toContain(`pn-flag-${entry.flag}-`);
    expect(svg).toContain("fill=");
  }
});

test("closed LocaleDropdown trigger displays only the selected language flag with accessible attributes", () => {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LocaleDropdown, {
        value: "pt-PT",
        label: "Idioma",
        options: appLanguages,
        hrefFor: (tag: string) => `/${tag}/`,
      }),
    ),
  );
  const triggerMatch = /<button[^>]*class="pn-locale-trigger"[^>]*>([\s\S]*?)<\/button>/.exec(html);
  expect(triggerMatch).not.toBeNull();
  const triggerInner = triggerMatch![1]!;
  expect(triggerInner).toContain("pn-flag-PT-");
  expect(triggerInner.replace(/<[^>]+>/g, "").trim()).toBe("");
  expect(html).toContain('aria-label="Idioma: Português"');
  expect(html).toContain('aria-haspopup="menu"');
  expect(html).toContain('aria-expanded="false"');
});

test("the form-field picker is named by its label and choice, and stays shut while a save runs", () => {
  const html = renderToStaticMarkup(
    createElement(LocaleDropdown, {
      field: true,
      value: "de",
      label: "App language",
      hint: "Hint",
      options: appLanguages,
      disabled: true,
      onSelect: () => {},
    }),
  );
  const trigger = /<button [^>]*>/.exec(html)![0];
  expect(trigger).toContain('aria-label="App language: Deutsch"');
  expect(trigger).toContain('aria-disabled="true"');
  expect(trigger).not.toMatch(/popovertarget/i);
  expect(html).toContain(`<label for="${/ id="([^"]+)"/.exec(trigger)![1]}"`);
  expect(html).toContain(`<p id="${/aria-describedby="([^"]+)"/.exec(trigger)![1]}"`);
});

test("public layout renders flag dropdown in header and all 27 EU and EFTA languages with flags in footer", async () => {
  const { dataRoutes, query } = createStaticHandler(routes);
  const context = await query(new Request("https://plannearby.com/de-CH/"));
  if (context instanceof Response) throw new Error("Unexpected redirect");
  const router = createStaticRouter(dataRoutes, context);
  const html = renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));

  expect(html).toContain('class="pn-locale-trigger"');
  expect(html).toContain("pn-flag-CH-");
  expect(html).not.toContain("pn-locale-switch");
  for (const entry of enabledLocales) {
    expect(html).toContain(`href="/${entry.tag}/"`);
    expect(html).toContain(entry.autonym);
  }
});
