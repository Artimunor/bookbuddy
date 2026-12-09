import { acknowledgeSafetyInstructionRoute, askSafetyQuestionRoute, getSafetyInstructionRoute, issueSafetyInstructionRoute, recordSafetyTeachBackRoute, type SafetyInstruction } from "@plannearby/api-contract";
import { uuid } from "expo";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useState } from "react";
import { useCommand, useRemote } from "../../api";
import { useFormat, useT } from "../../i18n";
import { useSession } from "../../session";
import { Button, Card, Dock, Screen, TextField, TwinCard } from "../../ui/controls";
import { Copy } from "../../ui/controls/shared";
import { HoldBanner } from "../../ui/live/HoldBanner";
import { BeaconThemeProvider } from "../../ui/theme";
import { useOffline } from "../s-02/flow";
import { readingLanguageLabel } from "../s-12/language";
import { confirmAction } from "../s-17/confirmAction";

type Checklist = { hazard: boolean; control: boolean; response: boolean };
export default function SafetyScreen() { return <BeaconThemeProvider field><SafetyRoute /></BeaconThemeProvider>; }
function SafetyRoute() {
  const { instructionId = "", versionId, assignmentId } = useLocalSearchParams<{ instructionId: string; versionId?: string; assignmentId?: string }>();
  const router = useRouter(); const offline = useOffline(); const { bootstrap } = useSession(); const t = useT();
  const creating = !!assignmentId && !versionId && bootstrap?.activeContext?.role === "foreman";
  const remote = useRemote(getSafetyInstructionRoute, { params: { id: instructionId }, ...(versionId ? { query: { versionId } } : {}) }, { enabled: !!instructionId && !creating && !offline });
  const acknowledge = useCommand(acknowledgeSafetyInstructionRoute); const verify = useCommand(recordSafetyTeachBackRoute); const question = useCommand(askSafetyQuestionRoute); const issue = useCommand(issueSafetyInstructionRoute);
  const d = creating ? verify.result ?? issue.result : remote.data;
  const [firstVersion] = useState(() => creating ? uuid.v4() : null);
  const [firstText, setFirstText] = useState("");
  const [firstLanguage, setFirstLanguage] = useState("es");
  const busy = [acknowledge.state, verify.state, question.state, issue.state].some(s => s === "sending" || s === "checking");
  const onBack = () => router.canGoBack() ? router.back() : router.replace("/" as Href);
  function issueFirst() {
    const text = firstText.trim(), language = firstLanguage.trim();
    if (!creating || !assignmentId || !instructionId || !firstVersion || d || offline || busy || !text || !language) return;
    const label = t("mobile.briefing.issue");
    confirmAction(router, { title: label, actionLabel: label, actionLabelKey: "mobile.briefing.issue",
      item: text, actor: bootstrap?.account.displayName ?? "", role: t("mobile.foremanHome.foreman"),
      effects: [t("mobile.cover.holdDetail")], offline, onReview: () => router.replace(`/safety/${instructionId}` as Href),
      onConfirm: async () => {
        const r = await issue.run({ params: { id: instructionId }, body: { payload: {
          id: firstVersion, assignmentId, expectedVersionId: null, original: { text, language },
        } } });
        if (r.ok) return "confirmed";
        return r.error.code === "INTERNAL_ERROR" || ("delivery" in r.error && r.error.delivery === "unknown") ? "uncertain" : "invalidated";
      },
    });
  }
  async function ack() { if (!d || offline || busy || d.viewer !== "worker" || d.state !== "awaiting_acknowledgement") return; const r = await acknowledge.run({ params: { id: instructionId }, body: { payload: { versionId: d.version.id, teachBackId: d.teachBack.id } } }); if (r.ok) await remote.refresh(); }
  function verifyAction(language: string, checklist: Checklist) {
    if (!d || offline || busy || d.viewer !== "issuer" || d.state !== "awaiting_teach_back" || !language.trim() || !Object.values(checklist).every(Boolean)) return;
    confirmAction(router, { title: t("mobile.briefing.verify"), actionLabel: t("mobile.briefing.verify"), actionLabelKey: "mobile.briefing.verify", item: t("mobile.briefing.recipient", { name: d.workerName, version: d.version.no }), actor: bootstrap?.account.displayName ?? d.version.issuedByName, role: t("mobile.foremanHome.foreman"), effects: [t("mobile.briefing.verifyEffect"), language], offline, onReview: () => {
      if (creating) router.replace(`/safety/${instructionId}?versionId=${encodeURIComponent(d.version.id)}` as Href);
      else void remote.refresh();
    }, onConfirm: async () => { const r = await verify.run({ params: { id: instructionId }, body: { payload: { id: uuid.v4(), versionId: d.version.id, language: language.trim(), checklist, outcome: "passed" } } }); if (r.ok) { if (!creating) await remote.refresh(); return "confirmed"; } return "delivery" in r.error && r.error.delivery === "unknown" ? "uncertain" : "invalidated"; } });
  }
  async function replace(text: string, language: string) { if (!d || offline || busy || d.viewer !== "issuer" || d.state === "superseded" || !text.trim() || !language.trim()) return; const r = await issue.run({ params: { id: instructionId }, body: { payload: { id: uuid.v4(), assignmentId: d.assignmentId, expectedVersionId: d.version.id, original: { text: text.trim(), language: language.trim() } } } }); if (r.ok) router.replace(`/safety/${instructionId}?versionId=${encodeURIComponent(r.data.version.id)}` as Href); }
  async function ask(text: string, language: string) { if (!d || offline || busy || d.viewer !== "worker" || d.state === "superseded" || !text.trim() || !language.trim()) return; const r = await question.run({ params: { id: instructionId }, body: { payload: { id: uuid.v4(), versionId: d.version.id, original: { text: text.trim(), language: language.trim() } } } }); if (r.ok) await remote.refresh(); }
  if (creating && !d) {
    const label = t("mobile.briefing.issue");
    return <Screen title={t("mobile.briefing.safetyTitle")} navigation={{ kind: "back", label: t("mobile.liveShift.back"), onPress: onBack }}
      dock={<Dock context={t("mobile.cover.holdDetail")} primary={{ label, onPress: issueFirst, disabled: offline || busy || !firstText.trim() || !firstLanguage.trim(), busy }} />}>
      <TextField label={t("mobile.briefing.instructionText")} value={firstText} onChangeText={setFirstText} multiline maxLength={16000} disabled={busy} />
      <TextField label={t("mobile.briefing.questionLanguage")} value={firstLanguage} onChangeText={setFirstLanguage} disabled={busy} />
      {offline && <Copy>{t("mobile.briefing.offline")}</Copy>}
      {issue.state === "checking" && <Copy>{t("mobile.briefing.checking")}</Copy>}
      {(issue.state === "failed" || issue.state === "conflict") && <Copy>{t("mobile.briefing.failed")}</Copy>}
    </Screen>;
  }
  return <SafetyView data={d} offline={offline} loading={remote.status === "loading"} busy={busy} checking={[acknowledge.state, verify.state, question.state, issue.state].includes("checking")} failed={[acknowledge.state, verify.state, question.state, issue.state].some(s => s === "failed" || s === "conflict")} questionSent={question.state === "done"} onBack={() => router.canGoBack() ? router.back() : router.replace("/" as Href)} onRetry={() => void remote.refresh()} onAcknowledge={() => void ack()} onVerify={verifyAction} onQuestion={(text, language) => void ask(text, language)} onIssue={(text, language) => void replace(text, language)} onReplacement={id => router.replace(`/safety/${instructionId}?versionId=${encodeURIComponent(id)}` as Href)} />;
}
export function SafetyView(p: { data: SafetyInstruction | null; offline: boolean; loading: boolean; busy: boolean; checking: boolean; failed: boolean; questionSent: boolean; onBack: () => void; onRetry: () => void; onAcknowledge: () => void; onVerify: (language: string, checklist: Checklist) => void; onQuestion: (text: string, language: string) => void; onIssue: (text: string, language: string) => void; onReplacement: (version: string) => void }) {
  const t = useT(); const format = useFormat(); const d = p.offline ? null : p.data; const [language, setLanguage] = useState("es"); const [text, setText] = useState(""); const [issuing, setIssuing] = useState(false); const [checks, setChecks] = useState<Checklist>({ hazard: false, control: false, response: false });
  const at = (n: number) => format.lines(n, d?.siteZone ?? "UTC")?.site ?? "";
  const isWorker = d?.viewer === "worker"; const done = d?.state === "acknowledged"; const superseded = d?.state === "superseded"; const waiting = d?.state === "awaiting_acknowledgement"; const canVerify = Object.values(checks).every(Boolean) && !!language.trim();
  const dock = d ? superseded ? <Dock primary={{ label: t("mobile.briefing.openVersion", { version: d.replacedBy.no }), onPress: () => p.onReplacement(d.replacedBy.id) }} /> : done ? <Dock primary={{ label: t("mobile.liveShift.backToShift"), onPress: p.onBack }} /> : isWorker ? <Dock context={waiting ? t("mobile.briefing.ackEffect") : t("mobile.briefing.ackLocked")} primary={{ label: t("mobile.briefing.acknowledge", { version: d.version.no }), onPress: p.onAcknowledge, disabled: !waiting || p.busy }} /> : d.state === "awaiting_teach_back" && !issuing ? <Dock context={t("mobile.briefing.verifyEffect")} primary={{ label: t("mobile.briefing.verify"), onPress: () => p.onVerify(language, checks), disabled: !canVerify || p.busy }} /> : undefined : undefined;
  return <Screen title={t("mobile.briefing.safetyTitle")} navigation={{ kind: "back", label: t("mobile.liveShift.back"), onPress: p.onBack }} dock={dock}>
    {p.loading && <Copy>{t("mobile.liveShift.loading")}</Copy>}{p.offline && <Copy>{t("mobile.briefing.offline")}</Copy>}{!p.loading && !p.offline && !d && <><Copy>{t("mobile.liveShift.error")}</Copy><Button label={t("mobile.liveShift.retry")} onPress={p.onRetry} /></>}{p.checking && <Copy>{t("mobile.briefing.checking")}</Copy>}{p.failed && <Copy>{t("mobile.briefing.failed")}</Copy>}
    {d && <>{superseded ? <HoldBanner state="superseded" label={t("mobile.briefing.replaced", { version: d.replacedBy.no })} /> : done && !d.holds.some(h => h.state === "active") ? <HoldBanner state="cleared" label={t("mobile.liveShift.holdCleared")} detail={at(d.acknowledgement.at)} /> : done ? <HoldBanner state="briefingRequired" label={t("mobile.liveShift.hold")} blocked={t("mobile.briefing.blocked")} action={t("mobile.briefing.safety")} /> : <HoldBanner state="briefingRequired" label={t("mobile.briefing.hold", { version: d.version.no })} blocked={t("mobile.briefing.blocked")} action={t("mobile.briefing.ackLocked")} />}
      <Copy variant="sectionTitle">{t("mobile.briefing.recipient", { name: d.workerName, version: d.version.no })}</Copy><Copy>{t("mobile.briefing.issued", { name: d.version.issuedByName, time: at(d.version.issuedAt) })}</Copy>
      {isWorker && d.reviewedHumanReadingAid && d.reviewedHumanReadingAid.language !== d.original.language ? <TwinCard state="translated"
        translation={{ text: d.reviewedHumanReadingAid.text, label: t("mobile.briefing.translation", { language: readingLanguageLabel(t, d.reviewedHumanReadingAid.language) }) }}
        original={{ text: d.original.text, label: t("mobile.briefing.original", { language: readingLanguageLabel(t, d.original.language) }) }} /> : <TwinCard state="original"
        original={{ text: d.original.text, label: t("mobile.briefing.original", { language: readingLanguageLabel(t, d.original.language) }) }} />}
      <Card dense>
        <Copy>{d.teachBack?.outcome === "passed"
          ? t("mobile.briefing.teachVerified", { name: d.teachBack.verifiedByName, language: readingLanguageLabel(t, d.teachBack.language), time: at(d.teachBack.at) })
          : t("mobile.briefing.teachNext", { name: d.version.issuedByName })}</Copy>
        <Copy variant="supporting">{(d.state === "acknowledged" || (d.state === "superseded" && d.acknowledgement)) && d.acknowledgement
          ? t("mobile.briefing.ackReceipt", { name: d.acknowledgement.workerName, time: at(d.acknowledgement.at) })
          : waiting && !isWorker ? t("mobile.briefing.waiting") : t("mobile.briefing.ackLocked")}</Copy>
      </Card>
      {!isWorker && d.state === "awaiting_teach_back" && !issuing && <><TextField label={t("mobile.briefing.spoken")} value={language} onChangeText={setLanguage} /><Button variant={checks.hazard ? "primary" : "neutral"} label={t("mobile.briefing.hazard")} onPress={() => setChecks({ ...checks, hazard: !checks.hazard })} /><Button variant={checks.control ? "primary" : "neutral"} label={t("mobile.briefing.control")} onPress={() => setChecks({ ...checks, control: !checks.control })} /><Button variant={checks.response ? "primary" : "neutral"} label={t("mobile.briefing.response")} onPress={() => setChecks({ ...checks, response: !checks.response })} /></>}
      {!superseded && (isWorker || issuing) && <><TextField label={issuing ? t("mobile.briefing.instructionText") : t("mobile.briefing.question")} value={text} onChangeText={setText} multiline maxLength={16000} /><TextField label={t("mobile.briefing.questionLanguage")} value={language} onChangeText={setLanguage} /><Button label={issuing ? t("mobile.briefing.issue") : t("mobile.briefing.sendQuestion")} disabled={p.busy || !text.trim() || !language.trim()} onPress={() => issuing ? p.onIssue(text, language) : p.onQuestion(text, language)} />{issuing && <Copy>{t("mobile.briefing.issueEffect")}</Copy>}{p.questionSent && <Copy>{t("mobile.briefing.questionSent")}</Copy>}</>}{!isWorker && !superseded && !issuing && <Button variant="quiet" label={t("mobile.briefing.issue")} onPress={() => { setText(""); setIssuing(true); }} />}</>}
  </Screen>;
}
