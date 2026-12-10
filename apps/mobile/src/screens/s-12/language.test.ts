import { enabledLocales } from "@plannearby/i18n/locales";
import { createMobileTranslator } from "@plannearby/i18n/mobile";
import { expect, test } from "bun:test";
import { appLanguageLabel } from "./language";

test("appLanguageLabel formats flag emoji and autonym for every enabled EU locale", () => {
  const { t } = createMobileTranslator("en");
  expect(enabledLocales).toHaveLength(24);
  for (const entry of enabledLocales) {
    const label = appLanguageLabel(t, entry.tag);
    expect(label).toContain(entry.autonym);
    expect(label).toContain(entry.flagEmoji);
  }
  expect(appLanguageLabel(t, "en")).toBe("🇬🇧 English");
  expect(appLanguageLabel(t, "ga")).toBe("🇮🇪 Gaeilge");
  expect(appLanguageLabel(t, "pt-PT")).toBe("🇵🇹 Português");
});
