import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("the app carries no investment feature or wording", () => {
  const found: string[] = [];
  for (const entry of fs.readdirSync("src", { recursive: true, withFileTypes: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isFile() || !/\.(ts|tsx|css)$/.test(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    if (/invest|\bOJK\b|risk_profile|\bhorizon\b|kelas aset|asset class|reksa dana/i.test(text))
      found.push(file);
  }
  assert.deepEqual(found, []);
});
