import { createCommercialClient, createJobsClient } from "@plannearby/api-client";
import type { HomeProjection, JobsPage } from "@plannearby/api-contract";
import { VISIT_STEPS, formatMoney, tradeLabelKey } from "@plannearby/domain";
import type { Translator } from "@plannearby/i18n";
import { createWebTranslator } from "@plannearby/i18n/web";
import { sharedEnumLabel } from "@plannearby/i18n/shared";
import { useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { Button, Page, PortalShell, Row, TwoClock, type BadgeProps, type GlyphName, type JobLineProps, type PageProps, type PortalShellProps } from "../../ui";
import { useSession } from "../session";
import { useScrollMemory } from "../scroll";
import { useUnread } from "../session/unread";
import { createTimes, type TimeOptions, type Times } from "../time";

export function usePortal() {
  const session = useSession();
  const t = createWebTranslator(session.locale).t;
  const clients = useMemo(() => ({
    jobs: createJobsClient(session.api),
    commercial: createCommercialClient(session.api),
  }), [session.api]);
  return { ...session, t, ...clients };
}
export type T = Translator<"web">["t"];

// Current customer projections use the trade code as the short job title.
export function jobTitle(t: T, trade: string | null | undefined, reference: string) {
  return !trade || trade === reference ? t("web.portal.work.untitled") : sharedEnumLabel(t, tradeLabelKey(trade));
}
export type Journey = Extract<HomeProjection, { audience: "customer" }>["upcoming"][number]["journey"];
export function stageLabel(t: T, step: Journey["step"]) {
  switch (step) {
    case "requested": return t("web.portal.work.requested");
    case "quoted": return t("web.portal.work.quoted");
    case "booked": return t("web.portal.work.booked");
    case "visit": return t("web.portal.work.visit");
    case "signed_off": return t("web.portal.work.signedOff");
    case "paid": return t("web.portal.work.paid");
  }
}
export function momentLabel(t: T, kind: Extract<HomeProjection, { audience: "customer" }>["recent"][number]["kind"]) {
  switch (kind) {
    case "requested": return t("web.portal.work.requested");
    case "quote_issued": return t("web.portal.work.eventQuoteIssued");
    case "quote_approved": return t("web.portal.work.eventQuoteApproved");
    case "visit_booked": return t("web.portal.work.eventVisitBooked");
    case "visit_revised": return t("web.portal.work.eventVisitRevised");
    case "cancelled": return t("web.portal.work.cancelled");
    case "change_issued": return t("web.portal.work.eventChange");
    case "completion_submitted": return t("web.portal.work.eventCompletion");
    case "signed_off": return t("web.portal.work.signedOff");
    case "bill_issued": return t("web.portal.work.eventBill");
    case "paid": return t("web.portal.work.paid");
    case "case_opened": return t("web.portal.work.eventCase");
    case "crew_confirmed": return t("web.portal.work.eventCrewConfirmed");
    case "on_the_way": return t("web.portal.work.eventOnWay");
    case "arrival_revised": return t("web.portal.work.eventArrivalRevised");
    case "arrival_withdrawn": return t("web.portal.work.eventArrivalWithdrawn");
    case "on_site": return t("web.portal.work.eventOnSite");
    case "working": return t("web.portal.work.eventWorking");
    case "paused": return t("web.portal.work.eventPaused");
    case "photo": return t("web.portal.work.eventPhoto");
    case "cover_arranging": return t("web.portal.work.eventCover");
    case "no_crew_available": return t("web.portal.schedule.noCrew");
    case "crew_updated": return t("web.portal.work.eventCrewUpdated");
    case "finished": return t("web.portal.work.eventFinished");
  }
}
type MomentKind = Parameters<typeof momentLabel>[1];
export function momentGlyph(kind: MomentKind): GlyphName {
  switch (kind) {
    case "requested": return "next";
    case "quote_issued": case "change_issued": case "completion_submitted": case "bill_issued": return "decision";
    case "quote_approved": case "signed_off": case "paid": case "finished": return "check";
    case "visit_booked": return "calendar";
    case "visit_revised": return "replace";
    case "cancelled": case "arrival_withdrawn": return "cancel";
    case "case_opened": case "no_crew_available": return "alert";
    case "crew_confirmed": case "cover_arranging": case "crew_updated": return "crew";
    case "on_the_way": return "van";
    case "arrival_revised": return "clock";
    case "on_site": return "pin";
    case "working": return "settings";
    case "paused": return "pause";
    case "photo": return "photo";
  }
}
export function line(t: T, journey: Journey): JobLineProps {
  const stages = (["requested", "quoted", "booked", "visit", "signed_off", "paid"] as const).map((id) => ({ id, label: stageLabel(t, id) }));
  const label = journey.cancelled ? t("web.portal.work.cancelled") : stageLabel(t, journey.step);
  return { stages, currentId: journey.step, ariaLabel: t("web.portal.work.stepCount", { index: stages.findIndex(stage => stage.id === journey.step) + 1, count: stages.length, stage: label }), quiet: journey.cancelled || journey.complete };
}
export function visitLabels(t: T) {
  return {
    confirmed: t("web.portal.schedule.confirmed"),
    on_the_way: t("web.portal.schedule.onWay"),
    on_site: t("web.portal.schedule.onSite"),
    working: t("web.portal.schedule.working"),
    finished: t("web.portal.schedule.finished"),
    cover_arranging: t("web.portal.schedule.cover"),
    no_crew_available: t("web.portal.schedule.noCrew"),
    paused: t("web.portal.schedule.paused"),
  };
}
export function dayLine(labels: Record<(typeof VISIT_STEPS)[number], string>, step: (typeof VISIT_STEPS)[number] | null, t: T): JobLineProps {
  return {
    stages: VISIT_STEPS.map(id => ({ id, label: labels[id] })),
    currentId: step ?? "",
    labelAll: true,
    ariaLabel: step
      ? t("web.portal.work.stepCount", { index: VISIT_STEPS.indexOf(step) + 1, count: VISIT_STEPS.length, stage: labels[step] })
      : t("web.portal.schedule.quiet"),
  };
}
/** Every time a portal page shows goes through here, so the site's clock, the reader's own and the year follow one rule. */
export function useTimes(): Times {
  const { locale, preferences } = useSession();
  return createTimes(locale, preferences?.twoClock ? preferences.displayZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined);
}
export function PortalClock({ at, zone, ...options }: { at: number; zone: string | null } & TimeOptions) {
  return <TwoClock {...useTimes().clock(at, zone, options)} />;
}
// A job has a provider and a site zone once a business claims it; every visit belongs to a claimed job.
export function claimed<J extends { providerName: string | null; siteZone: string | null }>(job: J): job is J & { providerName: string; siteZone: string } {
  return job.providerName !== null && job.siteZone !== null;
}
export function money(locale: string, minor: number, currency: Parameters<typeof formatMoney>[1] = "EUR") {
  return formatMoney(minor, currency, locale);
}
export function SignOutControl() {
  const { account, locale, signOut, signOutStatus } = useSession();
  const { t } = createWebTranslator(locale);
  if (!account) return null;
  const sending = signOutStatus === "sending";
  return <>
    <Button variant="secondary" disabled={sending} pending={sending} onClick={signOut}>{t("web.portal.auth.signOut")}</Button>
    {signOutStatus === "failed" && <p role="alert">{t("web.portal.auth.signOutFailed")}</p>}
  </>;
}

// Pages remount their own Frame on navigation, so the previous path outlives any single Frame.
let framePath: string | null = null;

export function Frame({ current, ...page }: PageProps & { current?: PortalShellProps["current"] }) {
  const { title } = page;
  const { account, t, locale } = usePortal();
  const unread = useUnread();
  const { pathname, key } = useLocation();
  const navigationType = useNavigationType();
  useScrollMemory(key, navigationType === "POP");
  const main = useRef<HTMLElement>(null);
  useEffect(() => { document.title = `${title} · Plan Nearby`; }, [title]);
  useEffect(() => {
    const previous = framePath;
    framePath = pathname;
    if (previous === null || previous === pathname) return;
    // Focus follows every navigation, but only a new entry starts at the top: the browser restores back and forward.
    main.current?.focus({ preventScroll: true });
    if (navigationType !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigationType]);
  const name = account?.displayName ?? account?.email ?? "";
  const badge = (count: number | undefined) => count ? { value: unreadValue(locale, count), label: t("web.portal.closeout.unread", { count }) } : undefined;
  const nav = {
    now: { label: t("web.portal.work.now"), to: "/portal/now" },
    bookings: { label: t("web.portal.work.bookings"), to: "/portal/bookings" },
    market: { label: t("shared.market.title"), to: "/portal/market" },
    messages: { label: t("web.portal.work.messages"), to: "/portal/messages", unread: badge(unread?.messages) },
    places: { label: t("web.portal.work.places"), to: "/portal/places" },
    settings: { label: t("web.portal.work.settings"), to: "/portal/settings" },
    help: { label: t("web.public.nav.help"), to: "/portal/help" },
  };
  const notifications = { label: t("web.portal.ps.notifications"), to: "/portal/notifications", unread: badge(unread?.notices), current: pathname === "/portal/notifications" };
  return <PortalShell identity={{ name, initials: name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase(), to: "/portal/settings" }} accountActions={account ? <SignOutControl /> : undefined} nav={nav} current={current} notifications={notifications} accountLabel={t("web.portal.work.account")} closeLabel={t("web.portal.work.close")} mainRef={main} navLabel={t("web.portal.work.navigation")} skipLabel={t("web.portal.work.skip")}><Page {...page} /></PortalShell>;
}
function unreadValue(locale: string, count: number) {
  const format = new Intl.NumberFormat(locale);
  return count > 99 ? `${format.format(99)}+` : format.format(count);
}
type CustomerCard = Extract<JobsPage, { audience: "customer" }>["items"][number];
export function jobStatus(t: T, { journey, nextStep, live }: Pick<CustomerCard, "journey" | "nextStep" | "live">): BadgeProps {
  if (journey.cancelled) return { label: t("web.portal.work.cancelled"), glyph: "cancel" };
  const stage: BadgeProps = journey.complete ? { label: stageLabel(t, journey.step), tone: "success" } : { label: stageLabel(t, journey.step), glyph: "clock" };
  switch (nextStep?.kind) {
    case "wait_for_provider": return { label: t("web.portal.work.waitingForProvider"), glyph: "clock" };
    case "wait_for_quote": return { label: t("web.portal.work.noQuote"), glyph: "clock" };
    case "review_quote": return { label: t("web.portal.status.quoteReview"), tone: "attention", glyph: "decision" };
    case "read_quote": return { label: t("shared.notice.quoteReady"), tone: "info", glyph: "decision" };
    case "wait_for_approver": return { label: t("web.portal.status.approval"), glyph: "clock" };
    // Once a visit has taken place the job may be finished, so a wait for more times is not a fact to lead with.
    case "wait_for_windows": return journey.step === "visit" ? { label: t("web.portal.work.eventQuoteApproved"), tone: "success" } : { label: t("web.portal.status.visitTimes"), glyph: "clock" };
    case "pick_window": return { label: t("shared.notice.visitWindowsOffered"), tone: "attention", glyph: "calendar" };
    case "review_revised_visit": return { label: t("web.portal.status.newTime"), tone: "attention", glyph: "replace" };
    case "visit": return live ? { label: t("shared.notice.visitLive"), tone: "info", glyph: "crew" } : { label: t("web.portal.work.eventVisitBooked"), tone: "success", glyph: "calendar" };
    case "review_change": return { label: t("web.portal.status.changeReview"), tone: "attention", glyph: "decision" };
    case "review_completion": case "sign_off": return { label: t("shared.notice.completionReady"), tone: "attention", glyph: "decision" };
    case "see_bill": return { label: t("shared.notice.billDue"), tone: "attention", glyph: "decision" };
    case "open_case": return { label: t("shared.notice.caseOpened"), tone: "critical" };
    default: return stage;
  }
}
export function Booking({ item }: { item: CustomerCard }) {
  const { t } = usePortal();
  return <Row to={`/portal/jobs/${encodeURIComponent(item.jobId)}`} title={jobTitle(t, item.title, item.reference)}
    detail={[item.place.alias, item.providerName, item.reference].filter(Boolean).join(" · ")} status={jobStatus(t, item)}
    end={item.nextVisit && !item.journey.cancelled && <PortalClock at={item.nextVisit.window.startsAt} end={item.nextVisit.window.endsAt} zone={item.siteZone} />} />;
}
