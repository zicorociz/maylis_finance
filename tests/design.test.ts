import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { THEME_COLOR, THEME_KEY, THEME_SCRIPT } from "../src/lib/theme.ts";

const css = fs.readFileSync("src/styles.css", "utf8");
type Rgb = [number, number, number];
const hex = (value: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
const tokens = (selector: string) => {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return new Map([...block.matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
};
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

for (const [name, selector] of [
  ["light", ":root"],
  ["dark", ".dark"],
] as const)
  test(`text meets WCAG AA (4.5:1) in the ${name} theme`, () => {
    const map = tokens(selector);
    const solid = (token: string, over = "card"): Rgb => {
      const value = map.get(token);
      assert.ok(value, `missing --${token}`);
      const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value);
      if (!rgba) return hex(value);
      const under = hex(map.get(over)!),
        alpha = Number(rgba[4]);
      return under.map((c, i) => Number(rgba[i + 1]) * alpha + c * (1 - alpha)) as Rgb;
    };
    const pairs: [string, string][] = [
      ...["background", "card", "surface", "muted", "accent"].flatMap((bg): [string, string][] => [
        ["foreground", bg],
        ["muted-foreground", bg],
      ]),
      ...["background", "card", "surface", "tint"].map((bg): [string, string] => ["brand", bg]),
      ...["background", "card", "surface"].flatMap((bg): [string, string][] => [
        ["danger", bg],
        ["success", bg],
      ]),
      ["foreground", "tint"],
      // Text also sits on the slowly moving light behind the page.
      ["muted-foreground", "ambient"],
      ["brand", "ambient"],
      ["warning-foreground", "warning"],
      ["primary-foreground", "primary"],
      ["primary-foreground", "primary-hover"],
      ["primary-foreground", "hero-from"],
      ["primary-foreground", "hero-to"],
      ["destructive-foreground", "destructive"],
    ];
    for (const [text, bg] of pairs) {
      const ratio = contrast(solid(text), solid(bg, bg === "ambient" ? "background" : "card"));
      assert.ok(ratio >= 4.5, `${text} on ${bg} is ${ratio.toFixed(2)}`);
    }
    assert.equal(map.get("background"), THEME_COLOR[name]);
  });

test("the old hard-edged style and raw palette do not come back", () => {
  const banned =
    /border-black|divide-black|shadow-\[\d|\d+px \d+px 0(px)? 0(px)? #|solid #000|#(111111|222222|2B70FA|8B46CE|FFC83D|F7F3EB)\b|\bbg-white\b|neo-/i;
  const found: string[] = [];
  for (const entry of fs.readdirSync("src", { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isFile() || !/\.(ts|tsx|css)$/.test(file)) continue;
    // The unused shadcn sidebar draws a hairline with a zero-offset shadow.
    const text = fs.readFileSync(file, "utf8").replaceAll("shadow-[0_0_0_1px", "");
    const hit = banned.exec(text);
    if (hit) found.push(`${file}: ${hit[0]}`);
  }
  assert.deepEqual(found, []);
});

test("the head script sets the theme before paint and survives blocked storage", () => {
  const run = (getItem: () => string | null) => {
    const state = { dark: false, color: "" };
    const document = {
      documentElement: {
        classList: { toggle: (_: string, on: boolean) => void (state.dark = on) },
      },
      createElement: () => ({
        setAttribute: (key: string, value: string) => {
          if (key === "content") state.color = value;
        },
      }),
      head: { appendChild: () => {} },
    };
    new Function("document", "localStorage", THEME_SCRIPT)(document, { getItem });
    return state;
  };
  assert.deepEqual(
    run(() => "dark"),
    { dark: true, color: THEME_COLOR.dark },
  );
  for (const value of ["light", null, "junk"])
    assert.deepEqual(
      run(() => value),
      { dark: false, color: THEME_COLOR.light },
    );
  assert.equal(
    run(() => {
      throw new Error("blocked");
    }).dark,
    false,
  );
  assert.ok(THEME_SCRIPT.includes(THEME_KEY));
});
