import { cartoBasemapTileUrls } from "@plannearby/domain";
import Constants from "expo-constants";

const extra = Constants.expoConfig?.extra;
const apiKey = typeof extra?.cartoBasemapsKey === "string" ? extra.cartoBasemapsKey : undefined;

export const MAP_TILE_URLS = cartoBasemapTileUrls(apiKey);
