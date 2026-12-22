import { useId, useState, type ReactNode, type Ref } from "react";
import { Link, type To } from "react-router";
import { Glyph, type GlyphName } from "./glyph";
import { Sheet } from "./overlays";

const destinations = ["now", "bookings", "market", "messages", "places", "settings", "help"] as const;
type Destination = (typeof destinations)[number];
const icons: Record<Destination, GlyphName> = { now: "home", bookings: "calendar", market: "crew", messages: "message", places: "pin", settings: "settings", help: "info" };
// The phone bar keeps the four destinations used daily; the rest sit behind the account entry.
const tabs = ["now", "bookings", "messages", "market"] as const;
const accountDestinations = ["places", "settings", "help"] as const;

type Unread = { value: string; label: string };
type NavItem = { label: string; to: To; unread?: Unread };

export type PortalShellProps = {
  identity: { name: string; initials: string; detail?: string; to?: To };
  accountActions?: ReactNode;
  nav: Record<Destination, NavItem>;
  current?: Destination;
  notifications?: NavItem & { current?: boolean };
  accountLabel: string;
  closeLabel: string;
  navLabel: string;
  skipLabel: string;
  mainRef?: Ref<HTMLElement>;
  children: ReactNode;
};

function NavCount({ unread }: { unread: Unread }) {
  return <>
    <bdi className="bb-nav-count tabular-nums" aria-hidden="true">{unread.value}</bdi>
    <span className="sr-only">{unread.label}</span>
  </>;
}

export function PortalShell({ identity, accountActions, nav, current, notifications, accountLabel, closeLabel, navLabel, skipLabel, mainRef, children }: PortalShellProps) {
  const mainId = useId();
  const [accountOpen, setAccountOpen] = useState(false);
  const accountCurrent = current !== undefined && (accountDestinations as readonly string[]).includes(current);
  const person = <>
    <span className="bb-avatar" data-tone="a" aria-hidden="true"><bdi>{identity.initials}</bdi></span>
    <span className="min-w-0">
      <bdi className="block text-label">{identity.name}</bdi>
      {identity.detail && <bdi className="block text-supporting text-muted">{identity.detail}</bdi>}
    </span>
  </>;

  return (
    <div className="bb-portal">
      <a className="bb-skip" href={`#${mainId}`}>{skipLabel}</a>
      <header className="bb-portal-header">
        <div className="bb-portal-header-inner">
          {accountActions ? <details className="relative">
            <summary className="bb-identity cursor-pointer list-none">{person}</summary>
            <div className="absolute start-0 top-full z-20 mt-2 min-w-44 space-y-2 rounded-xl border border-separator bg-surface p-3">
              {identity.to && <Link className="block p-2" to={identity.to}>{nav.settings.label}</Link>}
              {accountActions}
            </div>
          </details> : identity.to ? <Link to={identity.to} className="bb-identity">{person}</Link> : <div className="bb-identity">{person}</div>}
          {notifications && <Link className="bb-portal-bell" to={notifications.to} aria-current={notifications.current ? "page" : undefined}>
            <Glyph name="bell" />
            <span className="sr-only">{notifications.label}</span>
            {notifications.unread && <>
              <bdi className="bb-nav-count tabular-nums" aria-hidden="true">{notifications.unread.value}</bdi>
              <span className="sr-only">{notifications.unread.label}</span>
            </>}
          </Link>}
          <nav className="bb-portal-nav" aria-label={navLabel}>
            <ul>
              {destinations.map((destination) => {
                const item = nav[destination];
                return <li key={destination}>
                  <Link to={item.to} aria-current={current === destination ? "page" : undefined}>
                    <Glyph name={icons[destination]} />
                    <span>{item.label}</span>
                    {item.unread && <NavCount unread={item.unread} />}
                  </Link>
                </li>;
              })}
            </ul>
          </nav>
        </div>
      </header>
      <main id={mainId} ref={mainRef} tabIndex={-1} className="bb-portal-main">{children}</main>
      <nav className="bb-portal-tabs" aria-label={navLabel}>
        <ul>
          {tabs.map((destination) => {
            const item = nav[destination];
            return <li key={destination}>
              <Link to={item.to} aria-current={current === destination ? "page" : undefined}>
                <span className="bb-tab-icon"><Glyph name={icons[destination]} />{item.unread && <NavCount unread={item.unread} />}</span>
                <span>{item.label}</span>
              </Link>
            </li>;
          })}
          <li>
            <button type="button" aria-haspopup="dialog" aria-current={accountCurrent ? "page" : undefined} onClick={() => setAccountOpen(true)}>
              <span className="bb-tab-icon"><Glyph name="settings" /></span>
              <span>{accountLabel}</span>
            </button>
          </li>
        </ul>
      </nav>
      <Sheet title={accountLabel} closeLabel={closeLabel} open={accountOpen} onOpenChange={setAccountOpen}>
        <ul className="bb-inset-list">
          {accountDestinations.map((destination) => <li key={destination}>
            <Link to={nav[destination].to} className="bb-sheet-link" aria-current={current === destination ? "page" : undefined} onClick={() => setAccountOpen(false)}>
              <Glyph name={icons[destination]} /><span className="text-label">{nav[destination].label}</span>
            </Link>
          </li>)}
        </ul>
      </Sheet>
    </div>
  );
}
