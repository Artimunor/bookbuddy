import type { ReactNode } from "react";
import { StatusBanner } from "./cards";
import { Button } from "./controls";
import { Glyph, type GlyphName } from "./glyph";

const listRows = [0, 1, 2, 3];

export function LoadingState({ label, shape = "page" }: { label: string; shape?: "page" | "list" }) {
  return <div className="bb-loading" role="status">
    <span className="sr-only">{label}</span>
    <div className="bb-skeleton" data-shape={shape} aria-hidden="true">
      {shape === "list" ? listRows.map((row) => <div key={row}><i data-part="lead" /><span><i /><i /></span></div>)
        : <><i data-part="block" /><i /><i /><i data-part="block" /></>}
    </div>
  </div>;
}

export function ErrorState({ title, retryLabel, onRetry }: { title: string; retryLabel: string; onRetry: () => void }) {
  return <StatusBanner title={title} tone="critical" announce="assertive" action={<Button variant="secondary" onClick={onRetry}>{retryLabel}</Button>} />;
}

export function EmptyState({ title, detail, glyph = "info", action }: { title: string; detail?: string; glyph?: GlyphName; action?: ReactNode }) {
  return (
    <div className="bb-empty">
      <span className="bb-empty-icon"><Glyph name={glyph} /></span>
      <div><p className="text-section-title">{title}</p>{detail && <p className="mt-1 text-muted">{detail}</p>}</div>
      {action && <div>{action}</div>}
    </div>
  );
}
