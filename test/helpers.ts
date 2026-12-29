import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Account } from "../src/account.ts";
import type { Email } from "../src/mail-server.ts";

export function nth<T>(list: ArrayLike<T> | undefined, index: number): T {
  const item = list?.[index];
  assert.ok(item !== undefined, `expected an item at index ${index}`);
  return item;
}

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-mail-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function until(condition: () => boolean, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) { throw new Error("timed out waiting for a condition"); }
    await sleep(10);
  }
}

export const account: Account = {
  server: { serverUrl: "https://inbox.example.com", clientId: "id.access", clientSecret: "secret" },
  mailbox: { address: "shop@example.com", rules: { replies: "send", newEmails: "ask", approved: [] } },
};

export function email(id: string, changes: Partial<Email> = {}): Email {
  return {
    id, folder: "inbox", subject: "Order 7", sender: "ana@example.org", cc: undefined, date: "2026-12-29T10:00:00.000Z",
    body: "<p>Hello</p>", headers: [], attachments: [], ...changes,
  };
}
