import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { AccountStore } from "../../src/account.ts";
import { DEFAULT_RULES, type SendingRules } from "../../src/rules.ts";
import { until } from "../helpers.ts";
import { fakeInbox, MAILBOX, stored, type StoredEmail } from "./fake-inbox.ts";
import { gitProject, inboxReadResult, startPi, type StartOptions } from "./harness.ts";

const reply = { mailboxId: MAILBOX, originalEmailId: "e1", to: "ana@example.org", subject: "Re: Order 7", bodyHtml: "<p>Tomorrow</p>" };
const script = (tool: string, input: object) => `try { text(await tools.mcp__email__${tool}(${JSON.stringify(input)})); } catch (error) { text("blocked: " + error.message); }`;

const codemodeResults = (session: AgentSession): string => session.messages
  .flatMap(message => message.role === "toolResult" && message.toolName === "codemode" ? message.content : [])
  .map(part => part.type === "text" ? part.text : "").join("\n");

interface ConnectedOptions extends Partial<StartOptions> { emails?: StoredEmail[]; rules?: Partial<SendingRules> }

async function connected(t: TestContext, { emails = [], rules = {}, ...options }: ConnectedOptions = {}) {
  const server = await fakeInbox(t, emails);
  const project = gitProject(t);
  new AccountStore(project.agentDir, project.cwd).save({
    server: { serverUrl: server.url, clientId: "id.access", clientSecret: "secret" },
    mailbox: { address: MAILBOX, rules: { ...DEFAULT_RULES, ...rules } },
  });
  const pi = await startPi(t, { ...project, ...options });
  await until(() => pi.status("mail") === "mail");
  const run = async (tool: string, input: object) => {
    pi.model.setResponses([fauxAssistantMessage([fauxToolCall("codemode", { code: script(tool, input) })], { stopReason: "toolUse" }), fauxAssistantMessage("Done.")]);
    await pi.session.prompt("Go on");
    return codemodeResults(pi.session);
  };
  return { ...pi, server, run };
}

async function mcpReady(pi: { pi: { getAllTools(): { name: string }[] } }): Promise<void> {
  await until(() => pi.pi.getAllTools().some(({ name }) => name === "mcp__email__get_email"));
}

test("setup connects the mailbox, and an email is read, marked read and answerable", async t => {
  const server = await fakeInbox(t, [stored("e1")]);
  const project = gitProject(t);
  const pi = await startPi(t, {
    ...project,
    answers: [`${server.url}/mcp`, "id.access", "secret", 0, 0, 0, ""],
    responses: [fauxAssistantMessage([fauxToolCall("inbox_read", { numbers: [1] })], { stopReason: "toolUse" }), fauxAssistantMessage("Done.")],
  });
  await pi.session.prompt("/mail setup");
  assert.match(pi.notices.join("\n"), /New email to shop@example\.com now arrives/);
  await until(() => inboxReadResult(pi.session) !== undefined);
  const [above = "", untrusted = ""] = (inboxReadResult(pi.session) ?? "").split("<untrusted_inbox_content>");
  assert.match(above, /send_reply/);
  assert.match(untrusted, /Where is it\?/);
  assert.match(untrusted, /originalEmailId/);
  await until(() => server.emails[0]!.read);
  assert.deepEqual(pi.errors, []);
});

test("a wrong token is reported and nothing is saved", async t => {
  const server = await fakeInbox(t);
  const project = gitProject(t);
  const pi = await startPi(t, { ...project, answers: [server.url, "id.access", "wrong"] });
  await pi.session.prompt("/mail setup");
  assert.match(pi.notices.join("\n"), /refused the access token/);
  assert.equal(new AccountStore(project.agentDir, project.cwd).server(), undefined);
});

test("a reply to the sender goes out from a script without a question", async t => {
  const pi = await connected(t, { emails: [stored("e1", { read: true })] });
  await mcpReady(pi);
  assert.match(await pi.run("send_reply", reply), /sent/);
  assert.deepEqual(pi.server.calls, [{ name: "send_reply", arguments: reply }]);
  assert.deepEqual(pi.confirmations, []);
  assert.deepEqual(pi.errors, []);
});

test("a script cannot redirect a reply or use another mailbox", async t => {
  const pi = await connected(t, { emails: [stored("e1", { read: true })] });
  await mcpReady(pi);
  assert.match(await pi.run("send_reply", { ...reply, to: "eve@evil.test" }), /blocked: .*ana@example\.org/);
  assert.match(await pi.run("get_email", { mailboxId: "boss@example.com" }), /blocked: .*may only use the mailbox/);
  assert.deepEqual(pi.server.calls, []);
});

test("a new email waits for the user", async t => {
  const input = { mailboxId: MAILBOX, to: "bob@example.net", subject: "Hello", bodyHtml: "<p>Hi Bob</p>" };
  const declined = await connected(t, { approve: false });
  await mcpReady(declined);
  assert.match(await declined.run("send_email", input), /blocked: .*declined/);
  assert.match(declined.confirmations[0] ?? "", /bob@example\.net[\s\S]*Hi Bob/);
  assert.deepEqual(declined.server.calls, []);
});

test("changed rules apply at once", async t => {
  const pi = await connected(t, { emails: [stored("e1", { read: true })], answers: [2, 1] });
  await pi.session.prompt("/mail rules");
  assert.match(pi.notices.at(-1) ?? "", /Replies: drafts only\nNew emails: drafts only/);
  await mcpReady(pi);
  assert.match(await pi.run("send_reply", reply), /blocked/);
  assert.deepEqual(pi.server.calls, []);
});

test("the package loads as pi installs it, with its skill", async t => {
  const pi = await startPi(t, { ...gitProject(t), packageRoot: fileURLToPath(new URL("../..", import.meta.url)) });
  assert.deepEqual(pi.errors, []);
  assert.ok(pi.resourceLoader.getSkills().skills.some(({ name }) => name === "mail"));
  await pi.session.prompt("/mail");
  assert.match(pi.notices.at(-1) ?? "", /No mailbox is set up/);
});
