import { Link, type To } from "react-router";

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <span className="pn-brand-mark" aria-hidden="true">
      <img src="/favicon.svg" alt="" width={size} height={size} />
    </span>
  );
}

export function BrandLockup({ to, badge }: { to: To; badge?: string }) {
  return (
    <Link to={to} className="pn-brand-link">
      <BrandMark />
      <span className="pn-brand-copy">
        <span className="pn-brand-name">Plan Nearby</span>
        {badge && <span className="pn-brand-badge">{badge}</span>}
      </span>
    </Link>
  );
}
