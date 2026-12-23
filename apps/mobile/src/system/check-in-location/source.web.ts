import type { PointSource } from "./point";

/** A browser cannot say whether a position is made up, so only the phone app offers to save one. */
export const source: PointSource | null = null;
