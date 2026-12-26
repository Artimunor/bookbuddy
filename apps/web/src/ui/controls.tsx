import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Link, type To } from "react-router";
import { Glyph } from "./glyph";

const buttonVariants = {
  primary: "bb-button--primary",
  live: "bb-button--live",
  secondary: "bb-button--secondary",
  text: "bb-button--text",
  destructive: "bb-button--destructive",
};

type ButtonAppearance = {
  children: ReactNode;
  variant?: keyof typeof buttonVariants;
  className?: string;
};

export function Spinner() {
  return <span className="bb-spinner" aria-hidden="true" />;
}

export type ButtonProps = ButtonAppearance & Omit<ComponentPropsWithoutRef<"button">, keyof ButtonAppearance> & {
  pending?: boolean;
};

export function Button({ children, variant = "primary", className = "", pending = false, type = "button", onClick, ...button }: ButtonProps) {
  const unavailable = pending || button["aria-disabled"] === true || button["aria-disabled"] === "true";
  return (
    <button {...button} type={type} className={`bb-button ${buttonVariants[variant]} ${className}`}
      aria-busy={pending || undefined} aria-disabled={unavailable || undefined}
      onClick={(event) => {
        if (unavailable) event.preventDefault();
        else onClick?.(event);
      }}>
      {pending && <Spinner />}
      {children}
    </button>
  );
}

type ActionLinkProps = ButtonAppearance & { to: To };

export function ActionLink({ children, variant = "primary", className = "", to }: ActionLinkProps) {
  return <Link to={to} className={`bb-button ${buttonVariants[variant]} ${className}`}>{children}</Link>;
}

export type PageAction = { label: string; variant?: "primary" | "live" | "secondary" | "destructive" }
  & ({ to: To } | Pick<ButtonProps, "type" | "onClick" | "form" | "disabled" | "pending">);

/** `secondary` is only the other half of a decision, such as Decline. A place to go is a Row on the page. */
export type DockProps = { note?: string; primary: PageAction; secondary?: PageAction };

function DockAction({ action: { label, variant, ...action }, describedBy }: { action: PageAction; describedBy?: string }) {
  return "to" in action
    ? <ActionLink to={action.to} variant={variant}>{label}</ActionLink>
    : <Button {...action} variant={variant} aria-describedby={describedBy}>{label}</Button>;
}

/** `stacked` sets the buttons in a column on a wide screen, the primary one on top. */
export function Dock({ note, primary, secondary, stacked }: DockProps & { stacked?: boolean }) {
  const noteId = useId();
  const main = <DockAction key="primary" action={primary} describedBy={note ? noteId : undefined} />;
  const other = secondary && <DockAction key="secondary" action={{ variant: "secondary", ...secondary }} />;
  return (
    <div className="bb-dock" data-stacked={stacked}>
      {note && <p id={noteId} className="bb-dock-note">{note}</p>}
      <div className="bb-dock-bar">{stacked ? [main, other] : [other, main]}</div>
    </div>
  );
}

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "children" | "className" | "size" | "aria-invalid">;

export type TextFieldProps = InputProps & {
  label: string;
  hint?: string;
  error?: string;
};

function LabeledInput({ label, hint, error, id, "aria-describedby": description, ...input }: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${generatedId}-hint`;
  const errorId = `${generatedId}-error`;
  return (
    <div className="bb-field">
      <label htmlFor={inputId} className="text-label">{label}</label>
      <input {...input} id={inputId} className="bb-input" aria-invalid={error ? true : undefined}
        aria-describedby={[description, hint ? hintId : undefined, error ? errorId : undefined].filter(Boolean).join(" ") || undefined} />
      {hint && <p id={hintId} className="text-supporting text-muted">{hint}</p>}
      {error && <p id={errorId} className="text-supporting text-critical-ink">{error}</p>}
    </div>
  );
}

export function TextField({ type = "text", dir = "auto", ...props }: TextFieldProps) {
  return <LabeledInput {...props} type={type} dir={dir} />;
}

export type CodeFieldProps = Omit<TextFieldProps, "type" | "inputMode" | "dir" | "autoComplete" | "minLength" | "maxLength" | "pattern"> & {
  length?: number;
};

export function CodeField({ length = 6, ...props }: CodeFieldProps) {
  return <LabeledInput {...props} type="text" dir="ltr" inputMode="numeric" autoComplete="one-time-code"
    maxLength={length} pattern={`[0-9]{${length}}`} data-code="true" />;
}

export type ChoiceGroupProps<T extends string> = {
  label: string;
  options: readonly { value: T; label: ReactNode; detail?: ReactNode; disabled?: boolean }[];
  value: T | null;
  onValueChange: (value: T) => void;
  disabled?: boolean;
  /** `grid` sets short options side by side. */
  layout?: "stack" | "grid";
};

export function ChoiceGroup<T extends string>({ label, options, value, onValueChange, disabled, layout = "stack" }: ChoiceGroupProps<T>) {
  const groupId = useId();
  return <fieldset disabled={disabled} className="bb-field bb-choices" data-layout={layout}>
    <legend className="mb-2 text-label">{label}</legend>
    {options.map(option => <label className="bb-choice" key={option.value}>
      <input className="sr-only" type="radio" name={groupId} value={option.value}
        checked={value === option.value} disabled={option.disabled} onChange={() => onValueChange(option.value)} />
      <span className="bb-choice-body">
        <span className="bb-choice-indicator" aria-hidden="true">{value === option.value && <Glyph name="check" />}</span>
        <span className="min-w-0"><span className="bb-choice-label">{option.label}</span>{option.detail && <span className="bb-choice-detail">{option.detail}</span>}</span>
      </span>
    </label>)}
  </fieldset>;
}

export type StarRatingProps = {
  label: string;
  /** 0 while nothing is chosen. */
  value: number;
  onValueChange: (value: number) => void;
  starLabel: (count: number) => string;
  disabled?: boolean;
};

const stars = [1, 2, 3, 4, 5];

export function StarRating({ label, value, onValueChange, starLabel, disabled }: StarRatingProps) {
  const groupId = useId();
  return (
    <fieldset disabled={disabled} className="bb-field min-w-0">
      <legend className="mb-2 text-label">{label}</legend>
      <div className="bb-stars">
        {stars.map((star) => <label className="bb-star" key={star} data-on={star <= value || undefined}>
          <input className="sr-only" type="radio" name={groupId} value={star} checked={star === value} aria-label={starLabel(star)}
            onChange={() => onValueChange(star)} />
          <span><Glyph name="star" /></span>
        </label>)}
      </div>
    </fieldset>
  );
}

export type SegmentedControlProps<T extends string> = {
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T;
  onValueChange: (value: T) => void;
  name?: string;
  disabled?: boolean;
  /** For tabs, where the page already says what the choice is about. */
  hideLabel?: boolean;
};

/** For two or three short options; use ChoiceGroup or Picker for more. */
export function SegmentedControl<T extends string>({ label, options, value, onValueChange, name, disabled, hideLabel }: SegmentedControlProps<T>) {
  const groupId = useId();
  return (
    <fieldset disabled={disabled} className="bb-field min-w-0">
      <legend className={hideLabel ? "sr-only" : "mb-2 text-label"}>{label}</legend>
      <div className="bb-segments">
        {options.map((option) => (
          <label className="bb-segment" key={option.value}>
            <input className="sr-only" type="radio" name={name ?? groupId} value={option.value} checked={value === option.value}
              disabled={option.disabled} onChange={() => onValueChange(option.value)} />
            <span className="bb-segment-label">{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export type SwitchRowProps = {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  name?: string;
};

export function SwitchRow({ label, description, checked, onCheckedChange, disabled, name }: SwitchRowProps) {
  const id = useId();
  const descriptionId = `${id}-help`;
  return (
    <label className="bb-switch-row" htmlFor={id}>
      <span className="min-w-0">
        <span className="text-label" id={`${id}-label`}>{label}</span>
        {description && <span className="mt-1 block text-supporting text-muted" id={descriptionId}>{description}</span>}
      </span>
      <span className="bb-switch-target">
        <input className="sr-only" id={id} type="checkbox" role="switch" aria-labelledby={`${id}-label`}
          aria-describedby={description ? descriptionId : undefined}
          checked={checked} disabled={disabled} name={name} onChange={(event) => onCheckedChange(event.currentTarget.checked)} />
        <span className="bb-switch-track" aria-hidden="true"><span /></span>
      </span>
    </label>
  );
}
