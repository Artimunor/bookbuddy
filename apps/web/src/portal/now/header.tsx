import { Children, type ReactNode } from "react";
import { ActionLink } from "../../ui";
import type { T } from "./common";
import "./styles.css";

/** The page header with its action beside the title at every width: these pages keep the phone's tab bar, which a Dock would replace. */
export function TopHeader({ t, title, context, action }: { t: T; title: string; context?: ReactNode; action: boolean }) {
  return (
    <header className="bb-page-header top-header">
      <div className="bb-page-heading">
        <h1 className="text-page-title">{title}</h1>
        {context && <p className="bb-page-context">{context}</p>}
      </div>
      {action && <ActionLink to="/portal/new/describe" variant="secondary">{t("web.portal.work.newRequest")}</ActionLink>}
    </header>
  );
}

/** Facts on one grey line whose separators disappear where the line breaks. */
export function Dotted({ children }: { children: ReactNode }) {
  return <span className="dotted">{Children.toArray(children).map((child, index) => <span key={index}>{child}</span>)}</span>;
}
