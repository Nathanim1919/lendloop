// Sends valid and invalid signed messages to n8n and to Convex.
// Usage: node scripts/check-connection.mjs [n8n|convex]   (default: both)
// Set ENV_FILE and CONVEX_SITE_URL to check a hosted setup, as start-tunnel.sh shows.
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(new URL(`../${process.env.ENV_FILE ?? ".env.integration.local"}`, import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);

const targets = {
  n8n: {
    url: `${env.N8N_WEBHOOK_BASE_URL}/webhook/lendloop-ping`,
    secret: env.CONVEX_TO_N8N_SECRET,
    otherSecret: env.N8N_TO_CONVEX_SECRET,
    reply: "convexReplied",
  },
  convex: {
    url: `${process.env.CONVEX_SITE_URL ?? "http://127.0.0.1:3211"}/n8n/ping`,
    secret: env.N8N_TO_CONVEX_SECRET,
    otherSecret: env.CONVEX_TO_N8N_SECRET,
    reply: "message",
  },
};

const now = () => Math.floor(Date.now() / 1000);
const text = "ሰላም, café, 工具, 🔧";

async function send(target, { secret = target.secret, timestamp = now(), tamper, unsigned } = {}) {
  const { pathname } = new URL(target.url);
  const body = JSON.stringify({ message: text });
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}\nPOST\n${pathname}\n${body}`)
    .digest("hex");
  const headers = { "content-type": "application/json" };
  if (!unsigned) {
    headers["x-lendloop-timestamp"] = String(timestamp);
    headers["x-lendloop-signature"] = signature;
  }
  const response = await fetch(target.url, {
    method: "POST",
    headers,
    body: tamper ? body.replace("café", "cafe") : body,
    signal: AbortSignal.timeout(15_000),
  });
  return { status: response.status, body: await response.text() };
}

const cases = [
  ["valid, non-English text", {}, 200],
  ["changed body", { tamper: true }, 401],
  ["other direction's secret", { secret: "other" }, 401],
  ["10 minutes old", { timestamp: now() - 600 }, 401],
  ["10 minutes in the future", { timestamp: now() + 600 }, 401],
  ["no signature", { unsigned: true }, 401],
];

const only = process.argv[2];
let failed = 0;
for (const [name, target] of Object.entries(targets)) {
  if (only && only !== name) continue;
  const results = await Promise.all(
    cases.map(async ([label, options, expected]) => {
      const opts = options.secret ? { ...options, secret: target.otherSecret } : options;
      try {
        const { status, body } = await send(target, opts);
        const echoed = expected !== 200 || JSON.parse(body)[target.reply] === text;
        return { label, pass: status === expected && echoed, detail: `${status} ${body}` };
      } catch (error) {
        return { label, pass: false, detail: String(error.cause ?? error) };
      }
    }),
  );
  for (const { label, pass, detail } of results) {
    if (!pass) failed++;
    console.log(`${pass ? "PASS" : "FAIL"}  ${name}: ${label}${pass ? "" : `  -> ${detail}`}`);
  }
}
process.exitCode = failed ? 1 : 0;
