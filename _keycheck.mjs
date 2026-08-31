import { readFileSync } from "node:fs";
import crypto from "node:crypto";

const env = readFileSync(".env.local", "utf8");
let raw = null;
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^FIREBASE_PRIVATE_KEY=(.*)$/);
  if (m) raw = m[1];
}
// Strip surrounding double quotes if present.
let v = raw;
if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);

const backslashN = v.includes("\\n");
const realNewline = v.includes("\n");
console.log("contains literal backslash-n:", backslashN);
console.log("contains real newline:", realNewline);

const pk = v.replace(/\\n/g, "\n");
console.log("after replace -> real newlines:", (pk.match(/\n/g) || []).length);

function tryParse(label, s) {
  try {
    const key = crypto.createPrivateKey(s);
    console.log(label, "-> OK", key.asymmetricKeyType);
  } catch (e) {
    console.log(label, "-> FAIL", e.code);
  }
}
tryParse("de-escaped (\\n -> newline)", pk);
