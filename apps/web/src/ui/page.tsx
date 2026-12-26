import { useSyncExternalStore, type ReactNode, type Ref } from "react";
import { Link, type To } from "react-router";
import { Badge, type BadgeProps } from "./cards";
import { Dock, type DockProps } from "./controls";
import { Glyph } from "./glyph";

const wideScreen = "(width >= 60rem)";
function watchWideScreen(changed: () => void) {
  const query = window.matchMedia(wideScreen);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}
function useWideScreen() {
  return useSyncExternalStore(watchWideScreen, () => window.matchMedia(wideScreen).matches, () => false);
}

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

export function Page({ title, back, context, status, headingRef, header, width = "wide", aside, asideFirst, actions, children }: PageProps) {
  const wide = useWideScreen();
  // The action is rendered once, where it is shown, so tab order always matches what is on screen.
  const place = !actions ? null : !wide ? "end" : aside ? "aside" : header || width === "form" ? "end" : "header";
  const main = <div key="main" className="bb-page-main">{children}</div>;
  const side = aside && <aside key="aside" className="bb-page-aside">{aside}{place === "aside" && <Dock {...actions!} stacked />}</aside>;
  return (
    <div className="bb-page" data-width={width}>
      {header ?? <header className="bb-page-header">
        {back && <Link to={back.to} className="bb-page-back"><Glyph name="back" /><bdi>{back.label}</bdi></Link>}
        <div className="bb-page-heading">
          <div className="bb-page-title">
            <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-page-title"><bdi>{title}</bdi></h1>
            {status && <Badge {...status} />}
          </div>
          {context && <div className="bb-page-context">{context}</div>}
        </div>
        {place === "header" && <Dock {...actions!} />}
      </header>}
      <div className="bb-page-body" data-aside={aside ? true : undefined}>{asideFirst && !wide ? [side, main] : [main, side]}</div>
      {place === "end" && <Dock {...actions!} />}
    </div>
  );
}
