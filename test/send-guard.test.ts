import assert from "node:assert/strict";
import { test } from "node:test";
import type { Email } from "../src/mail-server.ts";
import type { SendingRules } from "../src/rules.ts";
import { SendGuard } from "../src/send-guard.ts";
import { account, email, nth } from "./helpers.ts";

const reply = { mailboxId: "shop@example.com", originalEmailId: "e1", to: "ana@example.org", subject: "Re: Order 7", bodyHtml: "<p>Done</p>" };
const fresh = { mailboxId: "shop@example.com", to: "eve@evil.test", subject: "Hi", bodyHtml: '<p>See <a href="https://example.org">this</a></p>' };

interface Options { rules?: Partial<SendingRules>; answer?: boolean; hasUI?: boolean; original?: () => Promise<Email | undefined>; connected?: boolean }

function setup({ rules = {}, answer = true, hasUI = true, original = async () => email("e1"), connected = true }: Options = {}) {
  const questions: { title: string; message: string }[] = [];
  const current = { ...account, mailbox: { ...account.mailbox, rules: { ...account.mailbox.rules, ...rules } } };
  const guard = new SendGuard(() => connected ? { account: current, source: { email: original } } : undefined);
  const approver = { hasUI, confirm: async (title: string, message: string) => { questions.push({ title, message }); return answer; } };
  return { check: (tool: string, input: Record<string, unknown>) => guard.refusal(tool, input, approver), questions };
}

test("a reply to the sender goes out without a question", async () => {
  const { check, questions } = setup();
  assert.equal(await check("mcp__email__send_reply", reply), undefined);
  assert.deepEqual(questions, []);
});

test("a reply to someone else is refused without a question", async () => {
  const { check, questions } = setup();
  assert.match(await check("mcp__email__send_reply", { ...reply, to: "eve@evil.test" }) ?? "", /ana@example\.org/);
  assert.deepEqual(questions, []);
});

test("a new email shows the user everything that would be sent", async () => {
  const { check, questions } = setup();
  assert.equal(await check("mcp__email__send_email", fresh), undefined);
  const { title, message } = nth(questions, 0);
  assert.match(title, /eve@evil\.test/);
  for (const part of ["shop@example.com", "Hi", "https://example.org"]) { assert.ok(message.includes(part), message); }
});

test("control characters cannot disguise what is asked", async () => {
  const { check, questions } = setup();
  await check("mcp__email__send_email", { ...fresh, subject: "Hi\x1b[2K\rgone\u202e", bodyHtml: "a\x1b[1Ab" });
  assert.doesNotMatch(nth(questions, 0).message, /[\x1b\r\u202e]/);
});

test("the user can say no, and without a user nothing that needs one is sent", async () => {
  assert.match(await setup({ answer: false }).check("mcp__email__send_email", fresh) ?? "", /user declined/i);
  const headless = setup({ hasUI: false });
  assert.match(await headless.check("mcp__email__send_email", fresh) ?? "", /cannot be asked/);
  assert.deepEqual(headless.questions, []);
  assert.equal(await setup({ hasUI: false }).check("mcp__email__send_reply", reply), undefined);
});

test("an approved address is written to without a question", async () => {
  const { check, questions } = setup({ rules: { approved: ["@evil.test"] } });
  assert.equal(await check("mcp__email__send_email", fresh), undefined);
  assert.deepEqual(questions, []);
});

test("no tool reaches another mailbox", async () => {
  const { check } = setup();
  for (const tool of ["get_email", "list_emails", "draft_reply", "send_reply", "send_email", "some_future_tool"]) {
    assert.match(await check(`mcp__email__${tool}`, { ...reply, mailboxId: "boss@example.com" }) ?? "", /shop@example\.com/, tool);
    assert.match(await check(`mcp__email__${tool}`, {}) ?? "", /shop@example\.com/, tool);
  }
  assert.equal(await check("mcp__email__get_email", { mailboxId: "shop@example.com", emailId: "e1" }), undefined);
});

test("deleting is always refused", async () => {
  assert.match(await setup().check("mcp__email__delete_email", { mailboxId: "shop@example.com", emailId: "e1" }) ?? "", /delet/i);
});

test("when the original email cannot be read, the reply is not sent", async () => {
  const { check } = setup({ original: async () => { throw new Error("The mail server cannot be reached."); } });
  assert.match(await check("mcp__email__send_reply", reply) ?? "", /cannot be reached/);
});

test("other tools, and an email server of the user's own, are left alone", async () => {
  assert.equal(await setup().check("bash", { command: "ls" }), undefined);
  assert.equal(await setup().check("mcp__email_other__send_email", {}), undefined);
  assert.equal(await setup({ connected: false }).check("mcp__email__send_email", fresh), undefined);
});
