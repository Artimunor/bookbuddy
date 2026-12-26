import type { ReactNode, Ref } from "react";
import { Link, type To } from "react-router";
import { Badge, type BadgeProps } from "./cards";
import { Dock, type DockProps } from "./controls";
import { Glyph } from "./glyph";

export type PageProps = {
  title: string;
  back?: { to: To; label: string };
  /** One grey line under the title. */
  context?: ReactNode;
  status?: BadgeProps;
  /** Makes the heading focusable, for a page that moves focus to it between steps. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** Replaces the whole header, so it must contain the page's h1. */
  header?: ReactNode;
  width?: "wide" | "form";
  /** A side column on wide screens; below the main content on a phone unless `asideFirst`. */
  aside?: ReactNode;
  asideFirst?: boolean;
  actions?: DockProps;
  children: ReactNode;
};

/**
 * The width decides placement in CSS only. Moving or remounting an element takes away its focus, its scroll
 * offset and an open dialog's modal state, so the markup is the same at every width.
 */
export function Page({ title, back, context, status, headingRef, header, width = "wide", aside, asideFirst, actions, children }: PageProps) {
  return (
    <div className="bb-page" data-width={width} data-top-action={actions && !aside && !header && width === "wide" ? true : undefined}>
      {header ?? <header className="bb-page-header">
        {back && <Link to={back.to} className="bb-page-back"><Glyph name="back" /><bdi>{back.label}</bdi></Link>}
        <div className="bb-page-heading">
          <div className="bb-page-title">
            <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-page-title"><bdi>{title}</bdi></h1>
            {status && <Badge {...status} />}
          </div>
          {context && <div className="bb-page-context">{context}</div>}
        </div>
      </header>}
      <div className="bb-page-body" data-aside={!aside ? undefined : asideFirst ? "first" : "last"}>
        <div className="bb-page-main">{children}</div>
        {aside && <div className="bb-page-side">
          <aside className="bb-page-aside">{aside}</aside>
          {actions && <Dock {...actions} stacked />}
        </div>}
      </div>
      {actions && !aside && <Dock {...actions} />}
    </div>
  );
}
