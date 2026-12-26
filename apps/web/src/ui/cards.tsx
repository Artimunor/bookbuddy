import { useId, type ReactNode } from "react";
import { Link, type To } from "react-router";
import { Spinner } from "./controls";
import { Glyph, type GlyphName } from "./glyph";

const toneGlyphs = { neutral: "info", info: "info", success: "check", attention: "clock", critical: "alert" } as const;
type Tone = keyof typeof toneGlyphs;

export type BadgeProps = { label: string; tone?: Tone; glyph?: GlyphName };

export function Badge({ label, tone = "neutral", glyph }: BadgeProps) {
  return <span className="bb-badge bb-tone" data-tone={tone}><Glyph name={glyph ?? toneGlyphs[tone]} />{label}</span>;
}

export function Card({ title, children, footer }: { title?: string; children: ReactNode; footer?: ReactNode }) {
  const id = useId();
  const Container = title ? "section" : "div";
  return (
    <Container className="bb-card" aria-labelledby={title ? id : undefined}>
      {title && <h2 className="text-section-title" id={id}>{title}</h2>}
      <div className="min-w-0">{children}</div>
      {footer && <div className="bb-card-footer">{footer}</div>}
    </Container>
  );
}

export type SectionProps = { title: string; action?: ReactNode; children: ReactNode };

/** Plain page content under a heading. A Card is for one object or one form; neither goes inside a Card. */
export function Section({ title, action, children }: SectionProps) {
  const id = useId();
  return (
    <section className="bb-section" aria-labelledby={id}>
      <div className="bb-section-header"><h2 className="text-section-title" id={id}>{title}</h2>{action}</div>
      {children}
    </section>
  );
}

export type FactListProps = {
  items: readonly { label: string; value: ReactNode; strong?: boolean }[];
  /** Every value under its label, for sentences and for dates with both clocks in a narrow column. */
  stacked?: boolean;
};

export function FactList({ items, stacked }: FactListProps) {
  return (
    <dl className="bb-facts" data-stacked={stacked || undefined}>
      {items.map(({ label, value, strong }) => <div key={label} data-strong={strong || undefined}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export type RowListProps = { label?: string; children: ReactNode };

export function RowList({ label, children }: RowListProps) {
  return <ul className="bb-rows" aria-label={label}>{children}</ul>;
}

export type RowProps = {
  title: ReactNode;
  detail?: ReactNode;
  /** The time or amount at the row's far edge; it wraps under the copy when space is short. */
  end?: ReactNode;
  status?: BadgeProps;
  lead?: GlyphName | { initials: string; tone?: "a" | "b" | "c" | "d" };
  unreadLabel?: string;
} & (
  | { to: To; state?: unknown; current?: boolean; onFollow?: () => void }
  | { onClick: () => void; disabled?: boolean; pending?: boolean }
  | { to?: never; onClick?: never }
);

/** One list item, so it belongs directly inside a RowList. */
export function Row({ title, detail, end, status, lead, unreadLabel, ...target }: RowProps) {
  const pending = "pending" in target && target.pending;
  const content = <>
    {lead && (typeof lead === "string"
      ? <span className="bb-row-lead"><Glyph name={lead} /></span>
      : <span className="bb-avatar" data-tone={lead.tone ?? "a"} aria-hidden="true"><bdi>{lead.initials}</bdi></span>)}
    <span className="bb-row-main">
      <span className="bb-row-copy">
        <span className="bb-row-title">
          {unreadLabel && <><span className="bb-row-dot" aria-hidden="true" /><span className="sr-only">{unreadLabel} </span></>}
          <bdi>{title}</bdi>
        </span>
        {detail && <span className="bb-row-detail"><bdi>{detail}</bdi></span>}
      </span>
      {(status || end) && <span className="bb-row-side">{status && <Badge {...status} />}{end && <span className="bb-row-end">{end}</span>}</span>}
    </span>
  </>;
  const unread = unreadLabel ? true : undefined;
  if ("to" in target && target.to !== undefined) {
    const { to, state, current, onFollow } = target;
    return <li><Link to={to} state={state} onClick={onFollow} aria-current={current ? "page" : undefined} className="bb-row" data-unread={unread}>{content}<Glyph name="chevron" className="bb-row-chevron" /></Link></li>;
  }
  if ("onClick" in target && target.onClick) return <li>
    <button type="button" className="bb-row" data-unread={unread} disabled={target.disabled} aria-busy={pending || undefined} aria-disabled={pending || undefined}
      onClick={pending ? undefined : target.onClick}>
      {content}{pending ? <Spinner /> : <Glyph name="chevron" className="bb-row-chevron" />}
    </button>
  </li>;
  return <li><div className="bb-row" data-unread={unread}>{content}</div></li>;
}

export type StatusBannerProps = {
  title: string;
  detail?: string;
  tone?: Tone;
  announce?: "polite" | "assertive";
  action?: ReactNode;
};

export function StatusBanner({ title, detail, tone = "info", announce, action }: StatusBannerProps) {
  return (
    <div className="bb-banner bb-tone" data-tone={tone}>
      <Glyph name={toneGlyphs[tone]} />
      <div className="min-w-0" role={announce === "assertive" ? "alert" : announce === "polite" ? "status" : undefined}>
        <p className="text-label">{title}</p>
        {detail && <p className="mt-1 text-supporting">{detail}</p>}
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

export type AuthoredPassage = { text: string; lang?: string };

export type TwinContent = {
  original: AuthoredPassage;
  reading:
    | { state: "original" }
    | { state: "translated"; passage: AuthoredPassage; originalLabel: string; translationLabel?: string }
    | { state: "pending" | "unavailable"; label: string };
  /** Keeps the original open beside its translation, wherever a person approves binding text. */
  originalShown?: boolean;
};

function Passage({ text, lang }: AuthoredPassage) {
  return <p className="bb-passage" dir="auto" lang={lang}>{text}</p>;
}

export function TwinText({ original, reading, originalShown }: TwinContent) {
  return <>
    <div className="bb-twin-reading">
      {reading.state === "translated" && reading.translationLabel && <p className="mb-1 text-caption text-muted">{reading.translationLabel}</p>}
      <Passage {...(reading.state === "translated" ? reading.passage : original)} />
    </div>
    {reading.state === "translated" ? originalShown ? <div className="bb-twin-original">
      <p className="mb-1 text-caption text-muted">{reading.originalLabel}</p>
      <Passage {...original} />
    </div> : <details className="bb-twin-original">
      <summary>{reading.originalLabel}</summary>
      <Passage {...original} />
    </details> : reading.state !== "original" && <p className="bb-twin-original text-supporting text-muted">{reading.label}</p>}
  </>;
}

export type TwinBubbleProps = TwinContent & {
  author: { name: string; role?: string };
  time: ReactNode;
  outgoing?: boolean;
};

export function TwinBubble({ author, time, outgoing, ...content }: TwinBubbleProps) {
  return (
    <article className="bb-twin-bubble" data-outgoing={outgoing || undefined}>
      <p className="bb-twin-head">
        <span><bdi className="bb-twin-author">{author.name}</bdi>{author.role && <> · {author.role}</>}</span>{" "}
        {typeof time === "string" ? <bdi className="tabular-nums">{time}</bdi> : time}
      </p>
      <div className="bb-twin-surface"><TwinText {...content} /></div>
    </article>
  );
}
