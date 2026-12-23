import { enabledLocales, type LocaleTag } from "@plannearby/i18n/locales";
import { type ComponentType } from "react";
import { Navigate, type RouteObject } from "react-router";
import { Deck } from "../public/deck";
import { Home } from "../public/home";
import { PublicLayout } from "../public/layout";
import { Book, Privacy, PublicHelp, PublicMarket, Repairs, Services, Terms } from "../public/pages";
import { publicPaths, type PublicPath } from "./public-paths";

type WebLocale = (typeof enabledLocales)[number];

export function publicLocaleRouteId(tag: LocaleTag): string {
  return `public-${tag}`;
}

const publicPageComponents: Record<PublicPath, ComponentType> = {
  "/": Home,
  "/deck": Deck,
  "/services": Services,
  "/services/repairs": Repairs,
  "/market": PublicMarket,
  "/book": Book,
  "/help": PublicHelp,
  "/privacy": Privacy,
  "/terms": Terms,
};

function publicRoutes(locale: WebLocale): RouteObject {
  return {
    id: publicLocaleRouteId(locale.tag),
    path: locale.tag,
    caseSensitive: true,
    loader: () => locale,
    Component: PublicLayout,
    children: publicPaths.map((path) => path === "/"
      ? { index: true, Component: publicPageComponents[path] }
      : { path: path.slice(1), caseSensitive: true, Component: publicPageComponents[path] }),
  };
}

export const routes: RouteObject[] = [
  ...enabledLocales.map(publicRoutes),
  {
    lazy: async () => ({ Component: (await import("../portal/session")).PortalLayout }),
    children: [
  {
    path: "portal",
    caseSensitive: true,
    children: [
      { index: true, element: <Navigate replace to="/portal/now" /> },
      { path: "sign-in", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/auth")).SignIn }) },
      { path: "register", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/auth")).Register }) },
      { path: "verify", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/auth")).Verify }) },
      { path: "setup", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/auth")).Setup }) },
      { path: "help", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/help")).Help }) },
      {
        id: "portal-protected",
        lazy: async () => ({ Component: (await import("../portal/session")).ProtectedPortal }),
        children: [
          { path: "invite/:opaque", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/invite")).Invitation }) },
          { path: "now", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/now")).Now }) },
          // A static import would load the member marketplace in the public prerender bundle.
          { path: "market", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/market")).Market }) },
          { path: "bookings", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/bookings")).Bookings }) },
          { path: "jobs/:id", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/jobs")).JobHome }) },
          { path: "jobs/:id/quote/:version", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/quote")).Quote }) },
          { path: "jobs/:id/live", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/live")).Live }) },
          { path: "jobs/:id/windows", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/windows")).Windows }) },
          { path: "jobs/:id/change/:version", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/change")).Change }) },
          { path: "jobs/:id/cancel", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/cancel")).Cancel }) },
          { path: "jobs/:id/withdrawal", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/withdrawal")).Withdrawal }) },
          { path: "new", lazy: async () => ({ Component: (await import("../portal/new")).RequestLayout }), children: [
            { path: "describe", lazy: async () => ({ Component: (await import("../portal/new")).Describe }) },
            { path: "place", lazy: async () => ({ Component: (await import("../portal/new")).RequestPlace }) },
            { path: "place/:id", lazy: async () => ({ Component: (await import("../portal/places")).PlaceDetail }) },
            { path: "review", lazy: async () => ({ Component: (await import("../portal/new")).ReviewRequest }) },
          ] },
          { path: "places", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/places")).Places }) },
          { path: "places/:id", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/places")).PlaceDetail }) },
          { path: "settings", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/settings")).Settings }) },
          { path: "settings/history", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/settings/history")).DeleteHistory }) },
          { path: "notifications", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/notifications")).Notifications }) },
          { path: "messages", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/messages")).Messages }) },
          { path: "messages/:id", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/messages")).Thread }) },
          { path: "jobs/:id/completion", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/completion")).Completion }) },
          { path: "jobs/:id/bill", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/bill")).Bill }) },
          { path: "jobs/:id/rating", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/rating")).Rating }) },
          { path: "jobs/:id/cases/:caseId", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/cases")).Cases }) },
        ],
      },
    ],
  },
  { lazy: async () => ({ Component: (await import("../portal/session")).ProtectedPortal }), children: [
    { path: "l/:opaque", caseSensitive: true, lazy: async () => ({ Component: (await import("../portal/notifications")).LinkResolver }) },
  ] },
    ],
  },
];
