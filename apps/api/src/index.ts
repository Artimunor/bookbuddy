import { app } from "./app";
import type { Bindings } from "./bindings";
import { consumeEffects, sweepDueWork } from "./effects/index";
import type { EffectsWake } from "./effects/index";
import { sweepMediaRetention } from "./modules/media/retention";

export { LiveTopic } from "./realtime/live-topic";

export default {
  fetch: app.fetch,
  queue: consumeEffects,
  async scheduled(controller, env) {
    // Each media sweep reads every old upload, kept ones too, and D1 bills each row; access to a file ends without it.
    const hourly = new Date(controller.scheduledTime).getUTCMinutes() === 0;
    await Promise.all([sweepDueWork(controller, env), hourly && sweepMediaRetention(env)]);
  },
} satisfies Required<Pick<ExportedHandler<Bindings, EffectsWake>, "fetch" | "queue" | "scheduled">>;
