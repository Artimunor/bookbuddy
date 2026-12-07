import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import configureApp from "../apps/mobile/app.config";

const root = resolve(import.meta.dir, "..");
const mobileRoot = resolve(root, "apps/mobile");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngHeader(path: string): { width: number; height: number; colorType: number; bytes: Buffer } {
  expect(existsSync(path)).toBe(true);
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(bytes.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    colorType: bytes[25]!,
    bytes,
  };
}

test("mobile app.config wires iOS, Android adaptive, notification, and web icons", () => {
  const prevFree = process.env.PLANPAL_LOCAL_FREE_SIGNING;
  delete process.env.PLANPAL_LOCAL_FREE_SIGNING;
  try {
    const config = configureApp({ config: {}, projectRoot: mobileRoot, staticConfigPath: null, packageJsonPath: null });
    expect(config.icon).toBe("./assets/icons/icon.png");
    expect(config.primaryColor).toBe("#0F5E45");
    expect(config.ios?.icon).toEqual({
      light: "./assets/icons/icon.png",
      dark: "./assets/icons/ios-dark.png",
      tinted: "./assets/icons/ios-tinted.png",
    });
    expect(config.android?.icon).toBe("./assets/icons/icon.png");
    expect(config.android?.adaptiveIcon).toEqual({
      foregroundImage: "./assets/icons/android-foreground.png",
      backgroundImage: "./assets/icons/android-background.png",
      backgroundColor: "#0F5E45",
      monochromeImage: "./assets/icons/android-monochrome.png",
    });
    expect(config.web?.favicon).toBe("./assets/icons/favicon.png");

    const notifications = config.plugins?.find(
      (plugin): plugin is [string, { icon?: string; color?: string }] =>
        Array.isArray(plugin) && plugin[0] === "expo-notifications",
    );
    expect(notifications?.[1]).toEqual({
      icon: "./assets/icons/notification-icon.png",
      color: "#0F5E45",
    });
  } finally {
    if (prevFree !== undefined) process.env.PLANPAL_LOCAL_FREE_SIGNING = prevFree;
  }
});

test("mobile icon PNGs match required dimensions and alpha channel rules", () => {
  // PNG colorType: 2 = RGB (opaque), 6 = RGBA (alpha channel)
  const expected: Array<{ file: string; size: number; colorType: number }> = [
    { file: "assets/icons/icon.png", size: 1024, colorType: 2 },
    { file: "assets/icons/ios-dark.png", size: 1024, colorType: 6 },
    { file: "assets/icons/ios-tinted.png", size: 1024, colorType: 2 },
    { file: "assets/icons/android-foreground.png", size: 1024, colorType: 6 },
    { file: "assets/icons/android-background.png", size: 1024, colorType: 2 },
    { file: "assets/icons/android-monochrome.png", size: 1024, colorType: 6 },
    { file: "assets/icons/notification-icon.png", size: 96, colorType: 6 },
    { file: "assets/icons/favicon.png", size: 48, colorType: 6 },
  ];

  for (const spec of expected) {
    const header = readPngHeader(resolve(mobileRoot, spec.file));
    expect({ file: spec.file, width: header.width, height: header.height, colorType: header.colorType }).toEqual({
      file: spec.file,
      width: spec.size,
      height: spec.size,
      colorType: spec.colorType,
    });
  }

  // Primary icon must not be a tiny blank solid-color square.
  expect(readFileSync(resolve(mobileRoot, "assets/icons/icon.png")).length).toBeGreaterThan(20_000);
});
