import type { Translator } from "@plannearby/i18n";
import { View } from "react-native";
import { useT } from "../../i18n";
import { TwinCard } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { readingLanguageLabel } from "../s-12/language";
import type { Reading } from "./reading";

type T = Translator<"mobile">["t"];
type Translated = Extract<Reading, { kind: "translated" }>;

const direction = (locale: string) => locale === "ar" ? "rtl" as const : "ltr" as const;
const alignment = (locale: string) => ({ writingDirection: direction(locale), textAlign: locale === "ar" ? "right" as const : "left" as const });

function translationLabel(t: T, reading: Translated) {
  const language = readingLanguageLabel(t, reading.language);
  return reading.origin === "machine" ? t("mobile.customerQuote.machineTranslation", { language }) : t("mobile.customerQuote.translation", { language });
}
// With a translation on screen the original is the text the customer agrees to, so it is named that way.
function originalLabel(t: T, locale: string, reading: Reading) {
  const language = readingLanguageLabel(t, locale);
  return reading.kind === "translated" ? t("mobile.customerQuote.originalBinding", { language }) : t("mobile.customerQuote.original", { language });
}
const statusLabel = (t: T, reading: Reading) =>
  reading.kind === "pending" ? t("mobile.customerQuote.pending") : reading.kind === "unavailable" ? t("mobile.customerQuote.unavailable") : null;

export function ReadingTwin({ title, original, originalLocale, reading }: { title: string; original: string; originalLocale: string; reading: Reading }) {
  const t = useT();
  const source = { text: original, label: originalLabel(t, originalLocale, reading), direction: direction(originalLocale) };
  if (reading.kind === "translated") return <TwinCard title={title} state="translated" original={source} translation={{ text: reading.text, label: translationLabel(t, reading), direction: direction(reading.language) }} />;
  if (reading.kind === "pending" || reading.kind === "unavailable") return <TwinCard title={title} state={reading.kind} original={source} status={statusLabel(t, reading)!} />;
  return <TwinCard title={title} state="original" original={source} />;
}

/** The same pairing as ReadingTwin for text that sits inside another card. `ink` recolours it for tinted surfaces. */
export function ReadingLine({ original, originalLocale, reading, ink }: { original: string; originalLocale: string; reading: Reading; ink?: string }) {
  const t = useT();
  const { color, space } = useBeaconTheme();
  const tint = ink ? { color: ink } : undefined;
  const status = statusLabel(t, reading);
  if (reading.kind === "translated") return <View style={{ gap: space.grid[2] }}>
    <View>
      <Copy variant="caption" style={{ color: ink ?? color.brandInk }}>{translationLabel(t, reading)}</Copy>
      <Copy style={[alignment(reading.language), tint]}>{reading.text}</Copy>
    </View>
    <View>
      <Copy variant="caption" style={{ color: ink ?? color.muted }}>{originalLabel(t, originalLocale, reading)}</Copy>
      <Copy style={[alignment(originalLocale), tint]}>{original}</Copy>
    </View>
  </View>;
  return <View>
    <Copy style={[alignment(originalLocale), tint]}>{original}</Copy>
    {status && <Copy variant="supporting" accessibilityLiveRegion="polite" style={{ color: ink ?? color.muted }}>{status}</Copy>}
  </View>;
}

/** Confirmation sheets list plain strings, so the translated consent goes first and the original follows under its label. */
export function consentEffects(t: T, original: string, originalLocale: string, reading: Reading): string[] {
  if (reading.kind !== "translated") return [original];
  return [`${translationLabel(t, reading)}\n${reading.text}`, `${originalLabel(t, originalLocale, reading)}\n${original}`];
}
