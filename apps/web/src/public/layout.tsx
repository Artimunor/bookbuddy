import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import { createWebTranslator } from "@plannearby/i18n/web";
import { useEffect, useState } from "react";
import { Link, Outlet, useLoaderData, useLocation } from "react-router";
import { localizedPath, type PublicPath } from "../entry/public-paths";
import { BrandLockup } from "./brand";
import {
  applyPublicTheme,
  publicPageMeta,
  readInitialTheme,
  saveLocalePreference,
  stripLocalePrefix,
  switchLocalePath,
  type PublicTheme,
  type WebLocale,
} from "./locale";

function SunIcon() {
  return (
    <svg className="pn-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg className="pn-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
    </svg>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg className="pn-icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? <path d="m6 6 12 12M18 6 6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

export function PublicLayout() {
  const locale = useLoaderData<() => WebLocale>();
  const location = useLocation();
  const { t } = createWebTranslator(locale.tag);
  const activePath = stripLocalePrefix(location.pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<PublicTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    document.documentElement.lang = locale.tag;
    document.documentElement.dir = locale.dir;
  }, [locale]);

  useEffect(() => {
    const meta = publicPageMeta(locale.tag, activePath);
    document.title = meta.title;
    let desc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!desc) {
      desc = document.createElement("meta");
      desc.name = "description";
      document.head.appendChild(desc);
    }
    desc.content = meta.description;
  }, [locale.tag, activePath]);

  useEffect(() => {
    const initial = readInitialTheme();
    setTheme(initial);
    setMounted(true);
    applyPublicTheme(initial, false);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  function toggleTheme() {
    const next: PublicTheme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyPublicTheme(next, true);
  }

  const navItems: { path: PublicPath; label: string; highlight?: boolean }[] = [
    { path: "/", label: t("web.public.nav.home") },
    { path: "/services", label: t("web.public.nav.services") },
    { path: "/deck", label: t("web.public.nav.deck"), highlight: true },
    { path: "/book", label: t("web.public.nav.book") },
    { path: "/help", label: t("web.public.nav.help") },
  ];

  const isCurrent = (path: PublicPath) =>
    path === "/services"
      ? activePath === "/services" || activePath === "/services/repairs"
      : activePath === path;

  const isDeck = activePath === "/deck";

  return (
    <div className="pn-site" data-route={isDeck ? "deck" : "page"}>
      <a href="#main" className="bb-skip">{t("web.public.nav.skip")}</a>

      <header className="pn-header">
        <div className="pn-header-inner">
          <BrandLockup to={localizedPath(locale.tag, "/")} />

          <nav className="pn-nav" aria-label={t("web.public.nav.primary")}>
            {navItems.map((item) => (
              <Link
                key={item.path}
                to={localizedPath(locale.tag, item.path)}
                className={`pn-nav-link${item.highlight ? " pn-nav-link--deck" : ""}`}
                aria-current={isCurrent(item.path) ? "page" : undefined}
              >
                {item.highlight && <span className="pn-live-dot" aria-hidden="true" />}
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="pn-header-actions">
            <div className="pn-locale-switch" role="group" aria-label={t("web.public.nav.language")}>
              {enabledLocales.map((entry) => {
                const active = entry.tag === locale.tag;
                const shortLabel = entry.tag === "pt-PT" ? "PT" : "EN";
                return (
                  <Link
                    key={entry.tag}
                    to={switchLocalePath(location.pathname, entry.tag as LocaleTag)}
                    lang={entry.tag}
                    title={entry.autonym}
                    aria-current={active ? "true" : undefined}
                    className={`pn-locale-pill${active ? " is-active" : ""}`}
                    onClick={() => saveLocalePreference(entry.tag as LocaleTag)}
                  >
                    {shortLabel}
                  </Link>
                );
              })}
            </div>

            {mounted && (
              <button
                type="button"
                className="pn-icon-btn"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? t("web.public.nav.themeLight") : t("web.public.nav.themeDark")}
                title={theme === "dark" ? t("web.public.nav.themeLight") : t("web.public.nav.themeDark")}
              >
                {theme === "dark" ? <SunIcon /> : <MoonIcon />}
              </button>
            )}

            <Link to="/portal/sign-in" className="pn-btn pn-btn--ghost pn-desktop-only">
              {t("web.public.nav.signIn")}
            </Link>
            <Link to="/portal/register" className="pn-btn pn-btn--primary pn-desktop-only">
              {t("web.public.nav.openApp")}
            </Link>

            <button
              type="button"
              className="pn-icon-btn pn-mobile-only"
              aria-expanded={menuOpen}
              aria-controls="pn-mobile-drawer"
              aria-label={menuOpen ? t("web.public.nav.closeMenu") : t("web.public.nav.menu")}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MenuIcon open={menuOpen} />
            </button>
          </div>
        </div>

        {menuOpen && (
          <div id="pn-mobile-drawer" className="pn-mobile-drawer">
            <nav aria-label={t("web.public.nav.primary")} className="pn-mobile-nav">
              {navItems.map((item) => (
                <Link
                  key={item.path}
                  to={localizedPath(locale.tag, item.path)}
                  className="pn-mobile-link"
                  aria-current={isCurrent(item.path) ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="pn-mobile-ctas">
              <Link to="/portal/sign-in" className="pn-btn pn-btn--secondary">
                {t("web.public.nav.signIn")}
              </Link>
              <Link to="/portal/register" className="pn-btn pn-btn--primary">
                {t("web.public.nav.register")}
              </Link>
            </div>
          </div>
        )}
      </header>

      <main id="main" className="pn-main">
        <Outlet context={locale} />
      </main>

      <footer className="pn-footer">
        <div className="pn-container">
          <div className="pn-footer-grid">
            <div className="pn-footer-brand">
              <BrandLockup to={localizedPath(locale.tag, "/")} />
              <p className="pn-footer-tagline">{t("web.public.footer.tagline")}</p>
              <p className="pn-footer-notice">{t("web.public.footer.pilotNotice")}</p>
            </div>

            <div className="pn-footer-col">
              <h2>{t("web.public.footer.product")}</h2>
              <ul>
                <li><Link to={localizedPath(locale.tag, "/")}>{t("web.public.nav.home")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/services")}>{t("web.public.nav.services")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/services/repairs")}>{t("web.public.footer.repairs")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/book")}>{t("web.public.nav.book")}</Link></li>
              </ul>
            </div>

            <div className="pn-footer-col">
              <h2>{t("web.public.footer.company")}</h2>
              <ul>
                <li><Link to={localizedPath(locale.tag, "/deck")}>{t("web.public.nav.deck")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/help")}>{t("web.public.nav.help")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/privacy")}>{t("web.public.footer.privacy")}</Link></li>
                <li><Link to={localizedPath(locale.tag, "/terms")}>{t("web.public.footer.terms")}</Link></li>
              </ul>
            </div>

            <div className="pn-footer-col">
              <h2>{t("web.public.footer.access")}</h2>
              <ul>
                <li><Link to="/portal/sign-in">{t("web.public.nav.signIn")}</Link></li>
                <li><Link to="/portal/register">{t("web.public.nav.register")}</Link></li>
                <li><Link to="/portal">{t("web.public.nav.openApp")}</Link></li>
                <li><Link to="/portal/help">{t("web.public.nav.help")}</Link></li>
              </ul>
            </div>
          </div>

          <div className="pn-footer-bottom">
            <p>{t("web.public.footer.platforms")}</p>
            <div className="pn-footer-locales">
              {enabledLocales.map((entry) => (
                <Link
                  key={entry.tag}
                  to={switchLocalePath(location.pathname, entry.tag as LocaleTag)}
                  lang={entry.tag}
                  aria-current={entry.tag === locale.tag ? "true" : undefined}
                  onClick={() => saveLocalePreference(entry.tag as LocaleTag)}
                >
                  {entry.autonym}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
