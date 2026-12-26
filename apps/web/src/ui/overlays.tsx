import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "./controls";

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
};

function Overlay({ open, onOpenChange, title, description, closeLabel, children, footer, sheet = false }: DialogProps & { sheet?: boolean }) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLDivElement>(null);
  const titleId = `${id}-title`;
  const descriptionId = `${id}-description`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    const previousFocus = document.activeElement;
    dialog.showModal();
    closeRef.current?.querySelector("button")?.focus({ preventScroll: true });

    return () => {
      if (dialog.open) dialog.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <dialog ref={dialogRef} className={`bb-overlay ${sheet ? "bb-overlay--sheet" : ""}`}
      aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClose={(event) => {
        if (!event.currentTarget.open && open) onOpenChange(false);
      }}>
      {sheet && <div className="bb-sheet-handle" aria-hidden="true" />}
      <header className="bb-overlay-header">
        <h2 id={titleId} className="text-section-title">{title}</h2>
        <div ref={closeRef}><Button variant="text" onClick={() => onOpenChange(false)}>{closeLabel}</Button></div>
      </header>
      <div className="bb-overlay-body">
        {description && <p id={descriptionId} className="mb-4 text-muted">{description}</p>}
        {children}
      </div>
      {footer && <footer className="bb-overlay-footer">{footer}</footer>}
    </dialog>
  );
}

export function Dialog(props: DialogProps) {
  return <Overlay {...props} />;
}

export function Sheet(props: DialogProps) {
  return <Overlay {...props} sheet />;
}
