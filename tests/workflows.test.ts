import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Node = { name: string; type: string; credentials?: Record<string, object> };
type Workflow = {
  id: string;
  nodes: Node[];
  settings: Record<string, unknown>;
  pinData: object;
};

const folder = new URL("../n8n/workflows/", import.meta.url);
const files = readdirSync(folder).filter((name) => name.endsWith(".json"));
const read = (file: string) => readFileSync(new URL(file, folder), "utf8");

/** Things that must never be in a workflow file. Patterns, so no real value is needed here. */
const FORBIDDEN: [string, RegExp][] = [
  ["a long hex value, like our signing secrets", /\b[0-9a-f]{32,}\b/i],
  ["a long random-looking value", /(?=[\w+/-]*\d)(?=[\w+/-]*[a-z])(?=[\w+/-]*[A-Z])[\w+/-]{40,}/],
  ["a Clerk, Stripe or webhook key", /\b(sk|pk|rk)_(test|live)_|\bwhsec_/],
  ["a bearer token", /bearer\s+[\w.-]{16,}/i],
  ["a private key", /-----BEGIN/],
  ["a password or secret field with a value", /"(hmacSecret|secret|password|apiKey|token)"\s*:\s*"[^"]+"/i],
  ["a real email address", /[\w.+-]+@(?!lendloop\.example\b)[\w-]+\.[a-z]{2,}/i],
];
const found = (text: string) => FORBIDDEN.filter(([, rule]) => rule.test(text)).map(([name]) => name);

describe.each(files)("n8n/workflows/%s", (file) => {
  const workflow = JSON.parse(read(file)) as Workflow;

  it("contains no secrets or personal data", () => {
    expect(found(read(file))).toEqual([]);
    expect(workflow.pinData).toEqual({});
    expect(Object.keys(workflow)).not.toContain("shared");
  });

  it("points to credentials by name only", () => {
    for (const node of workflow.nodes) {
      for (const credential of Object.values(node.credentials ?? {})) {
        expect(Object.keys(credential).sort()).toEqual(["id", "name"]);
      }
    }
  });

  it("does not keep data from successful runs", () => {
    expect(workflow.settings.saveDataSuccessExecution).toBe("none");
  });

  it("reports its failures, unless the error handler depends on it", () => {
    const withoutHandler = ["lendloopError", "lendloopSignedReq", "lendloopConnCheck"];
    expect(workflow.settings.errorWorkflow).toBe(
      withoutHandler.includes(workflow.id) ? undefined : "lendloopError",
    );
  });
});

it("the secret check itself notices each kind of secret", () => {
  const samples = [
    "3f".repeat(32),
    `Ab1${"xY9z".repeat(12)}`,
    "sk_" + "test_abc",
    "Bearer abcdefghijklmnop1234",
    "-----BEGIN PRIVATE KEY-----",
    '"password": "hunter2"',
    "someone@gmail.com",
  ];
  samples.forEach((sample, index) => expect(found(sample)).toContain(FORBIDDEN[index][0]));
});
