import { expect, test } from "bun:test";
import { checkApiMail } from "./check-wrangler";

type Config = Record<string, unknown>;

const resendProfile: Config = {
  env: {
    production: {
      secrets: { required: ["RESEND_API_KEY", "SUPPORT_EMAIL"] },
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com" },
    },
  },
};

const cloudflareProfile: Config = {
  env: {
    production: {
      send_email: [{ name: "SEND_EMAIL" }],
      secrets: { required: ["SUPPORT_EMAIL"] },
      vars: { MAIL_TRANSPORT: "cloudflare", MAIL_FROM: "no-reply@mail.plannearby.com" },
    },
  },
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

test("the clean resend and cloudflare mail profiles pass", () => {
  expect(problems(resendProfile)).toEqual([]);
  expect(problems(cloudflareProfile)).toEqual([]);
});

test("checkApiMail refuses every misconfigured or mixed mail profile", () => {
  const refused: Record<string, Config> = {
    "missing MAIL_TRANSPORT": production(resendProfile, {
      vars: { MAIL_FROM: "no-reply@mail.plannearby.com" },
    }),
    "unknown MAIL_TRANSPORT": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "smtp", MAIL_FROM: "no-reply@mail.plannearby.com" },
    }),
    "missing MAIL_FROM": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend" },
    }),
    "blank MAIL_FROM": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "   " },
    }),
    "cloudflare without SEND_EMAIL": production(cloudflareProfile, {
      send_email: undefined,
    }),
    "display-name MAIL_FROM": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "Plan Nearby <no-reply@mail.plannearby.com>" },
    }),
    "OTP_MAIL_DEV in production vars": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com", OTP_MAIL_DEV: "false" },
    }),
    "OTP_DEV_LOG_CODE in production vars": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com", OTP_DEV_LOG_CODE: "false" },
    }),
    "OTP_DEV_TEST_CODE in production vars": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com", OTP_DEV_TEST_CODE: "" },
    }),
    "resend with send_email": production(resendProfile, {
      send_email: [{ name: "SEND_EMAIL" }],
    }),
    "resend without required RESEND_API_KEY secret": production(resendProfile, {
      secrets: { required: ["SUPPORT_EMAIL"] },
    }),
    "cloudflare with required RESEND_API_KEY secret": production(cloudflareProfile, {
      secrets: { required: ["RESEND_API_KEY", "SUPPORT_EMAIL"] },
    }),
    "resend without required SUPPORT_EMAIL secret": production(resendProfile, {
      secrets: { required: ["RESEND_API_KEY"] },
    }),
    "cloudflare without required SUPPORT_EMAIL secret": production(cloudflareProfile, {
      secrets: undefined,
    }),
    "SUPPORT_EMAIL in production vars": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com", SUPPORT_EMAIL: "support@example.test" },
    }),
    "SUPPORT_EMAIL in top-level vars": {
      ...resendProfile,
      vars: { SUPPORT_EMAIL: "support@example.test" },
    },
    "RESEND_API_KEY in production vars": production(resendProfile, {
      vars: { MAIL_TRANSPORT: "resend", MAIL_FROM: "no-reply@mail.plannearby.com", RESEND_API_KEY: "re_leak" },
    }),
    "RESEND_API_KEY in top-level vars": {
      ...resendProfile,
      vars: { RESEND_API_KEY: "re_leak" },
    },
    "top-level send_email": {
      ...cloudflareProfile,
      send_email: [{ name: "SEND_EMAIL" }],
    },
    "top-level MAIL_FROM": {
      ...resendProfile,
      vars: { MAIL_FROM: "no-reply@mail.plannearby.com" },
    },
    "top-level MAIL_TRANSPORT": {
      ...resendProfile,
      vars: { MAIL_TRANSPORT: "resend" },
    },
  };

  for (const [name, config] of Object.entries(refused)) {
    expect({ name, refused: problems(config).length > 0 }).toEqual({ name, refused: true });
  }
});
