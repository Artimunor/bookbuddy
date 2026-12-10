import { cartoBasemapTileUrls } from "@plannearby/domain";
import { useSyncExternalStore } from "react";

export const MAP_TILE_URLS = cartoBasemapTileUrls(import.meta.env.VITE_PLANNEARBY_CARTO_BASEMAPS_KEY);

function getMapSchemeSnapshot(): "light" | "dark" {
  return typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function getServerMapSchemeSnapshot(): "light" | "dark" {
  return "light";
}

function subscribeMapScheme(onStoreChange: () => void): () => void {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export function useMapScheme(): "light" | "dark" {
  return useSyncExternalStore(subscribeMapScheme, getMapSchemeSnapshot, getServerMapSchemeSnapshot);
}
