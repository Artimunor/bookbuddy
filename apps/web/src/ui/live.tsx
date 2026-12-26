import type { CSSProperties, ReactNode } from "react";
import { Link, type To } from "react-router";
import { Glyph, type GlyphName } from "./glyph";

export type JobLineProps = {
  stages: readonly { id: string; label: string }[];
  currentId: string;
  ariaLabel: string;
  /** Caller-calculated estimate from the current step toward the next one, in [0, 1]. */
  fractionToNext?: number;
  estimateLabel?: string;
  notice?: { kind: "delayed" | "cover" | "cancelled"; label: string };
  quiet?: boolean;
  compact?: boolean;
  labelAll?: boolean;
  surface?: "neutral" | "capsule";
};

export function JobLine({ stages, currentId, ariaLabel, fractionToNext = 0, estimateLabel, notice, quiet, compact, labelAll, surface = "neutral" }: JobLineProps) {
  const current = stages.findIndex((stage) => stage.id === currentId);
  if (!stages.length) return null;
  const last = stages.length - 1;
  const paused = quiet || notice !== undefined;
  const estimate = !paused && estimateLabel && Number.isFinite(fractionToNext) ? Math.min(1, Math.max(0, fractionToNext)) : 0;
  const style = {
    "--bb-stage-count": stages.length,
    "--bb-track-inset": `${50 / stages.length}%`,
    "--bb-track-fill": `${current >= 0 && last > 0 ? 100 * Math.min(last, current + estimate) / last : 0}%`,
  } as CSSProperties;

  return (
    <div className="bb-job-line" data-surface={surface} data-labels={labelAll && !compact ? "all" : undefined}>
      <div className="bb-job-diagram" style={style} data-quiet={paused || undefined} role="img" aria-label={ariaLabel}>
        {last > 0 && <div className="bb-job-track" aria-hidden="true"><span /></div>}
        <ol className="bb-job-stages" aria-hidden="true">
          {stages.map((stage, index) => (
            <li className="bb-job-stage" key={stage.id} data-step={index < current ? "done" : index === current ? "current" : "next"}>
              <span className="bb-job-bead">{index < current && <Glyph name="check" />}</span>
              {!compact && (labelAll || index >= current) && <span className="bb-job-label">{stage.label}</span>}
            </li>
          ))}
        </ol>
      </div>
      {notice ? <p className="bb-job-note" data-notice={notice.kind}>
        <Glyph name={notice.kind === "cancelled" ? "cancel" : notice.kind === "cover" ? "crew" : "clock"} />{notice.label}
      </p> : estimate > 0 && <p className="bb-job-note">{estimateLabel}</p>}
    </div>
  );
}

export type LiveCapsuleProps = {
  to?: To;
  ariaLabel: string;
  source: string;
  sourceGlyph?: GlyphName;
  reference: string;
  state: { kind: "live" | "quiet" | "paused" | "finished"; label: string };
  time?: string;
  clocks?: Clock;
  /** Says which time `clocks` is when the state alone does not. A linked card reads only `ariaLabel`, so put it there too. */
  clocksLabel?: string;
  provenance: string;
  stageLine: Omit<JobLineProps, "surface" | "quiet">;
  size?: "hero" | "card" | "pill";
};

export function LiveCapsule({ to, ariaLabel, source, sourceGlyph = "van", reference, state, time, clocks, clocksLabel, provenance, stageLine, size = "hero" }: LiveCapsuleProps) {
  const clock = clocks && <TwoClock {...clocks} size={size === "hero" ? "display" : "label"} />;
  const content = (
      <div className="bb-live-content" aria-hidden={to !== undefined || undefined}>
        {size !== "pill" && <div className="bb-live-line text-supporting text-live-capsule-supporting-text">
          <span className="bb-live-source"><Glyph name={sourceGlyph} /><bdi>{source}</bdi></span>
          <bdi className="tabular-nums">{reference}</bdi>
        </div>}
        <div className="bb-live-line bb-live-title">
          <span className="bb-live-source">
            {size === "pill" && (state.kind === "finished" || state.kind === "paused"
              ? <Glyph name={state.kind === "finished" ? "check" : "pause"} />
              : <span className="bb-live-pip" />)}
            {state.label}
          </span>
          <span className="bb-live-trailing">
            {time && <bdi className="bb-live-time tabular-nums">{time}</bdi>}
            {to !== undefined && <Glyph name="chevron" />}
          </span>
        </div>
        {clock && clocksLabel ? <div><p className="text-supporting text-live-capsule-supporting-text">{clocksLabel}</p>{clock}</div> : clock}
        {size !== "pill" && <>
          <JobLine {...stageLine} surface="capsule" quiet={state.kind !== "live"} />
          {provenance && <p className="text-supporting text-live-capsule-supporting-text">{provenance}</p>}
        </>}
      </div>
  );
  return to !== undefined
    ? <Link to={to} aria-label={ariaLabel} className="bb-live-capsule" data-size={size} data-state={state.kind}>{content}</Link>
    : <section className="bb-live-capsule" data-size={size} data-state={state.kind}>{content}</section>;
}

export type ClockReading = { value: string; zoneLabel: string; dateTime?: string };
/** `main` is the site's clock; `own` is the reader's, present only when it is wanted and reads differently. */
export type Clock = { main: ClockReading; own?: ClockReading };

export type TwoClockProps = Clock & { size?: "text" | "label" | "display" };

function ClockValue({ value, dateTime }: Pick<ClockReading, "value" | "dateTime">) {
  return <bdi className="tabular-nums">{dateTime ? <time dateTime={dateTime}>{value}</time> : value}</bdi>;
}

/** One line of text that takes the type of whatever holds it, unless `size` says otherwise. */
export function TwoClock({ main, own, size = "text" }: TwoClockProps) {
  return (
    <span className="bb-clock" data-size={size}>
      <span><span className="bb-clock-value"><ClockValue {...main} /></span>{main.zoneLabel && <>{" "}<span className="bb-clock-note">{main.zoneLabel}</span></>}</span>
      {own && <>{" "}<span className="bb-clock-own bb-clock-note"><ClockValue {...own} /> {own.zoneLabel}</span></>}
    </span>
  );
}

const crewGlyph = { confirmed: "check", "on-the-way": "van", "on-site": "pin", hold: "pause", gap: "alert", replaced: "replace" } as const;

export type CrewDotsProps = {
  /** Only confirmed people in the scoped roster; status below applies to the crew, not individuals. */
  people: readonly { id: string; name: string; initials: string; role: string; tone?: "a" | "b" | "c" | "d" }[];
  status: keyof typeof crewGlyph;
  statusLabel: string;
  overflowLabel?: string;
};

export function CrewDots({ people, status, statusLabel, overflowLabel }: CrewDotsProps) {
  const visible = people.slice(0, 3);
  return (
    <div className="bb-crew" data-status={status}>
      <div className="bb-crew-avatars" aria-hidden="true">
        {visible.map(({ id, initials, tone = "a" }) => <span key={id} className="bb-avatar bb-crew-avatar" data-tone={tone}><bdi>{initials}</bdi></span>)}
        {people.length > visible.length && overflowLabel && <span className="bb-avatar bg-subtle"><bdi>{overflowLabel}</bdi></span>}
      </div>
      <div className="min-w-0">
        <p className="bb-crew-status text-label"><Glyph name={crewGlyph[status]} />{statusLabel}</p>
        {people.length > 0 && <ul className="bb-crew-names text-supporting text-muted">
          {people.map(({ id, name, role }) => <li key={id}><bdi>{name}</bdi>{role && <> · {role}</>}</li>)}
        </ul>}
      </div>
    </div>
  );
}

const stampGlyph = { crew: "crew", attendance: "pin", photo: "photo", decision: "decision", system: "info" } as const;

export type StampProps = {
  kind: keyof typeof stampGlyph;
  title: string;
  // Replaces the glyph of `kind` when the event itself has a fitting one.
  glyph?: GlyphName;
  // Says which job the event belongs to when the stamp is listed away from its job.
  context?: string;
  actor?: { name: string; role: string };
  time: ReactNode;
  dateTime?: string;
};

export function Stamp({ kind, title, glyph, context, actor, time, dateTime }: StampProps) {
  return (
    <article className="bb-stamp">
      <span className="bb-stamp-icon"><Glyph name={glyph ?? stampGlyph[kind]} /></span>
      <div className="bb-stamp-main">
        <div className="bb-stamp-copy">
          <p className="text-label">{title}</p>
          {(context || actor) && <p className="text-supporting text-muted">
            {context && <bdi>{context}</bdi>}{context && actor && " · "}
            {actor && <><bdi>{actor.name}</bdi>{actor.role && <> · {actor.role}</>}</>}
          </p>}
        </div>
        <p className="text-supporting text-muted">{typeof time === "string" ? <ClockValue value={time} dateTime={dateTime} /> : time}</p>
      </div>
    </article>
  );
}
