import type { HomeProjection } from "@plannearby/api-contract";
import type { ReactNode } from "react";
import type { To } from "react-router";
import { ActionLink, Glyph } from "../../ui";
import { jobStatus, money, type T } from "./common";
import { clockText, type Times } from "../time";
import { Dotted } from "./header";
import "./styles.css";

type Home = Extract<HomeProjection, { audience: "customer" }>;
export type DecisionKind = Home["decisions"][number]["kind"];

const decisionKinds: ReadonlySet<string> = new Set<DecisionKind>(["review_quote", "pick_window", "review_revised_visit", "review_change", "review_completion", "sign_off", "see_bill"]);
export function isDecision(kind: string): kind is DecisionKind {
  return decisionKinds.has(kind);
}

export function decisionPath(jobId: string, kind: DecisionKind, recordId: string) {
  const job = `/portal/jobs/${encodeURIComponent(jobId)}`;
  switch (kind) {
    case "review_quote": return `${job}/quote/${encodeURIComponent(recordId)}`;
    // A job can have times proposed for several visits; the window says which visit this decision is about.
    case "pick_window": case "review_revised_visit": return `${job}/windows?window=${encodeURIComponent(recordId)}`;
    case "review_change": return `${job}/change/${encodeURIComponent(recordId)}`;
    case "review_completion": case "sign_off": return `${job}/completion`;
    case "see_bill": return `${job}/bill`;
  }
}

export function decisionAction(t: T, kind: DecisionKind) {
  switch (kind) {
    case "review_quote": return t("web.portal.work.reviewQuote");
    case "pick_window": return t("web.portal.schedule.chooseTime");
    case "review_revised_visit": return t("web.portal.hub.reviewTime");
    case "review_change": return t("web.portal.schedule.change");
    case "review_completion": case "sign_off": return t("web.portal.closeout.review");
    case "see_bill": return t("web.portal.closeout.seeBill");
  }
}

export function decisionStatus(t: T, kind: DecisionKind) {
  return jobStatus(t, {
    journey: { step: "requested", cancelled: false, complete: false }, live: false,
    nextStep: { kind, recordId: null, at: null, waitingOn: null },
  });
}

/**
 * The site's deadline, then the reader's own time as a separate fact, so a line can break between them.
 * A bill has none here: collection may be on hold, and only the bill page knows.
 */
export function decisionDeadline(t: T, times: Times, kind: DecisionKind, at: number | null, zone: string | null): string[] {
  if (at === null || kind === "see_bill") return [];
  const { main, own } = times.clock(at, zone);
  const date = clockText({ main });
  const deadline = kind === "pick_window" || kind === "review_revised_visit" ? t("web.portal.work.chooseBy", { time: date }) : t("web.portal.work.expiry", { date });
  return own ? [deadline, clockText({ main: own })] : [deadline];
}

export function decisionAmount(locale: string, kind: DecisionKind, amount: { minor: number; currency: "EUR" } | null) {
  if (!amount) return null;
  return `${kind === "review_change" && amount.minor > 0 ? "+" : ""}${money(locale, amount.minor, amount.currency)}`;
}

type DecisionProps = {
  t: T;
  kind: DecisionKind;
  to: To;
  /** What the decision is about: the job and its place in a list, the provider on the job's own page. */
  subject: string;
  reference?: string;
  amount: string | null;
  detail: readonly string[];
  /** The night panel; a page shows at most one, and a live visit has the first claim to it. */
  featured: boolean;
  level: 2 | 3;
  children?: ReactNode;
};

export function Decision({ t, kind, to, subject, reference, amount, detail, featured, level, children }: DecisionProps) {
  const status = decisionStatus(t, kind);
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <article className={featured ? "bb-night decision-card" : "bb-card decision-card"} data-featured={featured || undefined}>
      <p className="decision-card-subject"><bdi>{subject}</bdi>{reference && <bdi className="tabular-nums">{reference}</bdi>}</p>
      <div className="decision-card-body">
        <div className="decision-card-copy">
          <div className="decision-card-lead">
            {featured
              ? <Heading className="text-page-title">{status.label}</Heading>
              : <Heading className="decision-card-heading"><span className="decision-card-icon"><Glyph name={status.glyph ?? "decision"} /></span>{status.label}</Heading>}
            {amount && <p className="decision-card-amount"><bdi>{amount}</bdi></p>}
          </div>
          {detail.length > 0 && <p className="decision-card-detail"><Dotted>{detail}</Dotted></p>}
        </div>
        <ActionLink to={to} variant={featured ? "live" : "primary"}>{decisionAction(t, kind)}</ActionLink>
      </div>
      {children}
    </article>
  );
}
