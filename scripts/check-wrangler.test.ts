import { expect, test } from "bun:test";
import { checkApiMail } from "./check-wrangler";

type Config = Record<string, unknown>;
const handoff: Config = {
  observability: { enabled: false },
  env: { production: { vars: { MAIL_OPERATOR_HANDOFF: "tail" } } },
};
const fullMail: Config = {
  env: { production: { send_email: [{ name: "SEND_EMAIL" }], vars: { MAIL_FROM: "mail@example.com" } } },
};

function production(config: Config, patch: Config): Config {
  const env = config.env as { production: Config };
  return { ...config, env: { production: { ...env.production, ...patch } } };
}

function problems(config: Config): string[] {
  const found: string[] = [];
  checkApiMail(config, "api", found);
  return found;
}

test("the clean handoff and the clean full-mail profiles pass", () => {
  expect(problems(handoff)).toEqual([]);
  expect(problems(fullMail)).toEqual([]);
});

test("handoff refuses every way to store the log or to mix in real mail", () => {
  const { observability: _, ...withoutObservability } = handoff;
  const refused: Record<string, Config> = {
    "observability absent": withoutObservability,
    "observability enabled": { ...handoff, observability: { enabled: true } },
    "log persistence": { ...handoff, observability: { enabled: false, logs: { enabled: true } } },
    "logpush": { ...handoff, logpush: true },
    "tail consumer": { ...handoff, tail_consumers: [{ service: "collector" }] },
    "send_email beside handoff": production(handoff, { send_email: [{ name: "SEND_EMAIL" }] }),
    "top-level handoff var": { ...handoff, vars: { MAIL_OPERATOR_HANDOFF: "tail" } },
  };
  for (const [name, config] of Object.entries(refused)) expect({ name, refused: problems(config).length > 0 }).toEqual({ name, refused: true });
});
