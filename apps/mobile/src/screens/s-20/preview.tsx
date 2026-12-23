import { accountHistorySchema, type AccountHistory } from "@plannearby/api-contract";
import type { HistoryState } from "@plannearby/api-client";
import type { ScreenPreview } from "../../preview/screens/types";
import { DeleteHistoryView, type DeleteHistoryViewProps } from "./Screen";

const ids = (name: string, count: number) => Array.from({ length: count }, (_, index) => `${name}_${index}`);
const history = accountHistorySchema.parse({
  asOf: Date.parse("2026-12-23T10:00:00Z"), hiddenBefore: null, kept: { jobs: 14, attendance: 52, messages: 310, ratings: 3 },
  groups: { places: ids("place", 1), notices: ids("notice", 2_000), posts: ids("post", 2), uploads: ids("upload", 4), availability: ids("hours", 23),
    live_location: ids("visit", 1), check_in_locations: ids("event", 6) },
  names: { place_0: "Casa de mis padres, junto al faro de Sant Antoni", post_0: "Garden maintenance", post_1: "Fliesen- und Mosaikverlegearbeiten" },
});
const nothing: AccountHistory = { ...history, kept: { jobs: 0, attendance: 0, messages: 0, ratings: 0 },
  groups: { places: [], notices: [], posts: [], uploads: [], availability: [], live_location: [], check_in_locations: [] } };
const choose: HistoryState = { step: "choose", busy: null, history, chosen: ["notices", "posts"], code: null, problem: null, visibilityProblem: null, deleted: [] };
const code: HistoryState = { ...choose, step: "code", chosen: ["places", "posts", "uploads"], code: { expiresAt: Date.now() + 600_000, resendAt: Date.now() + 45_000 } };
const manyPlaces = ids("place", 40);
const many: AccountHistory = { ...history, groups: { ...history.groups, places: manyPlaces },
  names: { ...history.names, ...Object.fromEntries(manyPlaces.slice(1).map((id, index) => [id, `Apartment ${index + 2}`])) } };
const noop = () => {};

const states: Record<string, { state: HistoryState | null } & Partial<DeleteHistoryViewProps>> = {
  choose: { state: choose },
  empty: { state: { ...choose, history: nothing, chosen: [] } },
  hidden: { state: { ...choose, history: { ...history, hiddenBefore: history.asOf } } },
  "hide-failed": { state: { ...choose, visibilityProblem: "failed" } },
  needed: { state: choose, needed: { places: true, uploads: true } },
  "code-unconfirmed": { state: { ...choose, problem: { kind: "unconfirmed", request: "code" } } },
  loading: { state: { ...choose, history: null, busy: "load" } },
  "load-failed": { state: { ...choose, history: null, problem: { kind: "failed" } } },
  offline: { state: null, offline: true },
  "offline-loaded": { state: choose, offline: true },
  code: { state: code, initialCode: "482913" },
  "code-needed": { state: code, initialCode: "482913", needed: { places: false, uploads: true } },
  "many-places": { state: { ...choose, history: many, chosen: ["places", "posts"] } },
  "code-many-places": { state: { ...code, history: many, chosen: ["places", "posts"] }, initialCode: "482913" },
  "wrong-code": { state: { ...code, problem: { kind: "wrong_code", triesLeft: 3 } } },
  expired: { state: { ...code, code: { expiresAt: 1, resendAt: 1 }, problem: { kind: "expired" } } },
  "code-unusable": { state: { ...code, code: null, problem: { kind: "code_unusable" } } },
  locked: { state: { ...code, code: { expiresAt: Date.now() + 600_000, resendAt: 1 }, problem: { kind: "wait", request: "deletion", until: Date.now() + 900_000 } } },
  "code-limit": { state: { ...code, code: { expiresAt: Date.now() + 600_000, resendAt: 1 }, problem: { kind: "wait", request: "code", until: Date.now() + 900_000 } }, initialCode: "482913" },
  "delete-failed": { state: { ...code, problem: { kind: "failed" } }, initialCode: "482913" },
  unconfirmed: { state: { ...code, problem: { kind: "unconfirmed", request: "deletion" } } },
  done: { state: { ...choose, step: "done", history: { ...history, groups: { ...history.groups, places: [], posts: [], uploads: [] } }, chosen: [], deleted: ["places", "posts", "uploads"] } },
};

export const previews: ScreenPreview[] = Object.entries(states).map(([state, props]) => ({ id: "S-20", state, render: () =>
  <DeleteHistoryView offline={false} email="claire@example.com" needed={{ places: false, uploads: false }} canHide onRetry={noop} onLeave={noop} onSavedLocations={noop} {...props} /> }));
