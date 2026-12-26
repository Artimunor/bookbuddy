import type { AccountSettingsPatch } from "@plannearby/api-contract";
import { saveLocalePreference } from "../../public/locale";
import { appLanguages } from "../../public/languages";
import { Button, Card, Picker, Row, RowList, Section, SegmentedControl, StatusBanner, SwitchRow } from "../../ui";
import { Frame, SignOutControl, usePortal } from "../now/common";
import { readingLanguageOptions } from "../reading-languages";
import { usePortalAuth } from "../session";
import { usePendingOperation } from "../session/pending-operation";
import { PendingReceiptNotice } from "../session/pending-receipt";
import "./styles.css";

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
  const { displayName, email } = bootstrap.account;
  return <Frame current="settings" title={t("web.portal.work.settings")} aside={<Section title={t("web.portal.work.account")}>
    <div className="settings-account">
      {displayName && <p className="text-label"><bdi>{displayName}</bdi></p>}
      <p className={displayName ? "text-supporting text-muted" : "text-label"}><bdi dir="ltr">{email}</bdi></p>
    </div>
    <div className="settings-sign-out"><SignOutControl /></div>
  </Section>}>
    <Card title={t("web.portal.ps.languageDisplay")}>
      <div className="settings-form">
        {command.state === "failed" && <StatusBanner tone="critical" announce="assertive" title={t("web.portal.auth.notSaved")} />}
        {command.state === "checking" && <StatusBanner tone="attention" announce="polite" title={t("web.portal.auth.uncertain")}
          action={<Button variant="secondary" onClick={command.check}>{t("web.portal.work.checkAgain")}</Button>} />}
        <PendingReceiptNotice state={command.state} />
        <div className="settings-group">
          <div className="settings-languages">
            <Picker grid label={t("web.portal.ps.appLanguage")} value={locale} options={appLanguages} disabled={disabled} onSelect={next => {
              saveLocalePreference(next);
              void save({ uiLocale: next });
            }} />
            <Picker grid label={t("web.portal.auth.reading")} hint={t("web.portal.auth.originalHint")} value={readingLanguage} options={readingLanguageOptions(locale, t("web.portal.auth.original"))} disabled={disabled} onSelect={next => void save({ readingLocale: next || null })} />
          </div>
          <p className="text-supporting text-muted">{t("web.portal.ps.unchangedTerms")}</p>
        </div>
        <div className="settings-group">
          <SwitchRow label={t("web.portal.auth.twoClock")} description={t("web.portal.auth.twoClockHint")} checked={preferences.twoClock} disabled={disabled} onCheckedChange={twoClock=>void save({twoClock, displayZone: twoClock ? Intl.DateTimeFormat().resolvedOptions().timeZone : null})}/>
        </div>
        <div className="settings-group">
          <SegmentedControl label={t("web.portal.ps.appearance")} value={preferences.theme} disabled={disabled} options={[{value:"system",label:t("web.portal.ps.system")},{value:"light",label:t("web.portal.ps.light")},{value:"dark",label:t("web.portal.ps.dark")}]} onValueChange={theme=>{ if(theme !== preferences.theme) void save({theme}); }}/>
        </div>
      </div>
    </Card>
    <Section title={t("web.portal.ps.yourData")}>
      <RowList><Row lead="clock" to="/portal/settings/history" title={t("shared.history.title")} detail={t("shared.history.hint")} /></RowList>
    </Section>
  </Frame>;
}
