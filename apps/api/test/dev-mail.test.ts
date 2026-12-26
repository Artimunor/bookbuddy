import { expect, spyOn, test } from "bun:test";
import { createFixtureMail } from "../dev/mail";
import { loadDeliveryKey, sealDelivery } from "../src/modules/auth/crypto";
import { otpEmailEffect, otpMessage } from "../src/modules/auth/mail-effect";

test("the demo prints the code of a code mail and nothing of any other mail", async () => {
  const printed: string[] = [];
  const info = spyOn(console, "info").mockImplementation((line: string) => { printed.push(line); });
  try {
    const mail = createFixtureMail(true);
    const key = (await loadDeliveryKey("A".repeat(43)))!;
    for (const [email, synthetic] of [["fixture@example.test", true], ["person@example.com", false]] as const) {
      const sealed = await sealDelivery(key, "effect", otpMessage(email, "482910", synthetic, "en", undefined));
      const message = await otpEmailEffect.prepareMail(key, { id: "effect", kind: otpEmailEffect.kind, resource_ref: `${"x".repeat(87)}.${sealed}` }, {});
      await mail.send(message!, "effect");
    }
    expect(printed.splice(0)).toEqual(["[local-mail] OTP for fixture@example.test: 482910", "[local-mail] OTP for person@example.com: 482910"]);
    await mail.send({ to: "support@example.test", subject: "Plan Nearby support 123456", text: "My door code is 654321" }, "support");
    expect(printed.join("\n")).not.toMatch(/support@example\.test|\d{6}/);
    printed.length = 0;
    await createFixtureMail(false).send({ to: "fixture@example.test", subject: "Code", text: "482910", carriesCode: true }, "effect");
    expect(printed.join("\n")).not.toContain("482910");
  } finally { info.mockRestore(); }
});
