import type { AuthBindings } from "./config";
import type { EffectsWake } from "./effects/index";
import type { TranslationBindings } from "./providers/translate";
import type { LiveTopic } from "./realtime/live-topic";

export interface Bindings extends AuthBindings, TranslationBindings {
  DB: D1Database;
  MARKET_GEO?: { fetch(url: string): Promise<Response> };
  EVIDENCE?: R2Bucket;
  // Stops one upload URL from being replayed in a loop. Without it, as in the Bun demo, nothing is capped.
  MEDIA_UPLOAD_LIMIT?: RateLimit;
  LIVE: DurableObjectNamespace<LiveTopic>;
  // Caps the points one session may send. Without it, as in the Bun demo, nothing is capped.
  LIVE_LOCATION_LIMIT?: RateLimit;
  EFFECTS: Queue<EffectsWake>;
  SYNC_CURSOR_HMAC_KEY?: string;
  PUBLIC_APP_ORIGIN?: string;
  EXPO_ACCESS_TOKEN?: string;
  // Deploy with the independently verified local Plan Nearby case steward's account ID.
  CASE_STEWARD_ACCOUNT_ID?: string;
}

export type ApiEnv = {
  Bindings: Bindings;
  Variables: { requestId: string };
};
