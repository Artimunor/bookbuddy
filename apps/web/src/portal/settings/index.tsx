import type { AccountSettingsPatch } from "@plannearby/api-contract";
import type { LocaleTag } from "@plannearby/i18n/locales";
import { Link } from "react-router";
import { saveLocalePreference } from "../../public/locale";
import { appLanguages, LocaleDropdown, type LanguageOption } from "../../public/LocaleDropdown";
import { Button, Card, Glyph, SegmentedControl, SwitchRow } from "../../ui";
import { Frame, SignOutControl, usePortal } from "../now/common";
import { usePortalAuth } from "../session";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";

export function Settings() {
  const { bootstrap, acceptBootstrap, reload, t, locale } = usePortal();
  const authClient = usePortalAuth();
  const command = usePendingOperation("settings", (body: { operationId: string; expectedRevision: number; payload: AccountSettingsPatch }) => authClient.patchSettings(body), acceptBootstrap, undefined, { onCommitted: reload });
  if (!bootstrap) return null;
  const preferences = bootstrap.preferences;
  const disabled = command.state === "sending" || command.state === "checking";
  function save(payload: AccountSettingsPatch) {
    if (!bootstrap || disabled) return;
    command.start({ operationId: crypto.randomUUID(), expectedRevision: bootstrap.preferences.revision, payload });
  }
  const names = new Intl.DisplayNames([locale], { type: "language" });
  const readingLanguage = preferences.readingLocale ?? "";
  const readingLanguages: LanguageOption[] = [{ value: "", name: t("web.portal.auth.original") },
    ...["en","es","de","ro","ar","pt-PT"].map(tag => ({ value: tag, name: names.of(tag) ?? tag, flag: appLanguages.find(language => language.value === tag)?.flag }))];
  return <Frame current="settings" title={t("web.portal.ps.languageDisplay")}><h1 className="text-page-title">{t("web.portal.ps.languageDisplay")}</h1>
    <Card><LocaleDropdown<LocaleTag> field label={t("web.portal.ps.appLanguage")} value={locale} options={appLanguages} disabled={disabled} onSelect={next => {
      if (next !== locale) {
        saveLocalePreference(next);
        void save({ uiLocale: next });
      }
    }} /></Card>
    <Card><LocaleDropdown field label={t("web.portal.auth.reading")} hint={t("web.portal.auth.originalHint")} value={readingLanguage} options={readingLanguages} disabled={disabled} onSelect={next => {
      if (next !== readingLanguage) void save({ readingLocale: next || null });
    }} /></Card>
    <Card>
      <SwitchRow label={t("web.portal.auth.twoClock")} description={t("web.portal.auth.twoClockHint")} checked={preferences.twoClock} disabled={disabled} onCheckedChange={twoClock=>void save({twoClock, displayZone: twoClock ? Intl.DateTimeFormat().resolvedOptions().timeZone : null})}/>
      <SegmentedControl label={t("web.portal.ps.appearance")} value={preferences.theme} disabled={disabled} options={[{value:"system",label:t("web.portal.ps.system")},{value:"light",label:t("web.portal.ps.light")},{value:"dark",label:t("web.portal.ps.dark")}]} onValueChange={theme=>{ if(theme !== preferences.theme) void save({theme}); }}/>
    </Card>
    {command.state === "failed" && <p role="alert">{t("web.portal.auth.notSaved")}</p>}{command.state === "checking" && <><p role="status">{t("web.portal.auth.uncertain")}</p><Button onClick={command.check}>{t("web.portal.work.checkAgain")}</Button></>}<p>{t("web.portal.ps.unchangedTerms")}</p>
    <PendingReceiptNotice state={command.state} />
    <Card><Link to="/portal/settings/history" className="flex min-h-11 items-center justify-between gap-3">
      <span className="min-w-0"><span className="block text-label">{t("shared.history.title")}</span><span className="block text-supporting text-muted">{t("shared.history.hint")}</span></span>
      <Glyph name="chevron" />
    </Link></Card>
    <Card><SignOutControl /></Card>
  </Frame>;
}
