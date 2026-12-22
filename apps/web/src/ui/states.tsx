import type { ReactNode } from "react";
import { StatusBanner } from "./cards";
import { Button } from "./controls";
import { Glyph, type GlyphName } from "./glyph";

export function LoadingState({ label }: { label: string }) {
  return <div className="bb-loading" role="status"><span className="bb-spinner" aria-hidden="true" /><p className="text-supporting text-muted">{label}</p></div>;
}

export function ErrorState({ title, retryLabel, onRetry }: { title: string; retryLabel: string; onRetry: () => void }) {
  return <StatusBanner title={title} tone="critical" announce="assertive" action={<Button onClick={onRetry}>{retryLabel}</Button>} />;
}

export function EmptyState({ title, detail, glyph = "info", action }: { title: string; detail?: string; glyph?: GlyphName; action?: ReactNode }) {
  return (
    <div className="bb-empty">
      <span className="bb-empty-icon"><Glyph name={glyph} /></span>
      <div><h3 className="text-section-title">{title}</h3>{detail && <p className="mt-1 text-muted">{detail}</p>}</div>
      {action && <div>{action}</div>}
    </div>
  );
}
