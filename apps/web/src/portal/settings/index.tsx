import type { AccountSettingsPatch } from "@plannearby/api-contract";
import { saveLocalePreference } from "../../public/locale";
import { appLanguages } from "../../public/languages";
import { Button, Card, Picker, Row, RowList, SegmentedControl, SwitchRow } from "../../ui";
import { Frame, SignOutControl, usePortal } from "../now/common";
import { readingLanguageOptions } from "../reading-languages";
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
  const readingLanguage = preferences.readingLocale ?? "";
  return <Frame current="settings" width="form" title={t("web.portal.ps.languageDisplay")}>
    <Card><Picker grid label={t("web.portal.ps.appLanguage")} value={locale} options={appLanguages} disabled={disabled} onSelect={next => {
      saveLocalePreference(next);
      void save({ uiLocale: next });
    }} /></Card>
    <Card><Picker grid label={t("web.portal.auth.reading")} hint={t("web.portal.auth.originalHint")} value={readingLanguage} options={readingLanguageOptions(locale, t("web.portal.auth.original"))} disabled={disabled} onSelect={next => void save({ readingLocale: next || null })} /></Card>
    <Card><div className="space-y-4">
      <SwitchRow label={t("web.portal.auth.twoClock")} description={t("web.portal.auth.twoClockHint")} checked={preferences.twoClock} disabled={disabled} onCheckedChange={twoClock=>void save({twoClock, displayZone: twoClock ? Intl.DateTimeFormat().resolvedOptions().timeZone : null})}/>
      <SegmentedControl label={t("web.portal.ps.appearance")} value={preferences.theme} disabled={disabled} options={[{value:"system",label:t("web.portal.ps.system")},{value:"light",label:t("web.portal.ps.light")},{value:"dark",label:t("web.portal.ps.dark")}]} onValueChange={theme=>{ if(theme !== preferences.theme) void save({theme}); }}/>
    </div></Card>
    {command.state === "failed" && <p role="alert">{t("web.portal.auth.notSaved")}</p>}{command.state === "checking" && <><p role="status">{t("web.portal.auth.uncertain")}</p><Button onClick={command.check}>{t("web.portal.work.checkAgain")}</Button></>}<p>{t("web.portal.ps.unchangedTerms")}</p>
    <PendingReceiptNotice state={command.state} />
    <RowList><Row to="/portal/settings/history" title={t("shared.history.title")} detail={t("shared.history.hint")} /></RowList>
    <div><SignOutControl /></div>
  </Frame>;
}
