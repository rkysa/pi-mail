import assert from "node:assert/strict";
import { test } from "node:test";
import { decideNewEmail, decideReply, parseApproved, replyAddress, type SendingRules } from "../src/rules.ts";
import { email } from "./helpers.ts";

const rules = (changes: Partial<SendingRules> = {}): SendingRules => ({ replies: "send", newEmails: "ask", approved: [], ...changes });
const replyTo = (value: string) => ({ headers: [{ key: "reply-to", value }] });

test("approved entries are addresses or whole domains", () => {
  assert.deepEqual(parseApproved("Ana@Example.org, @example.com ana@example.org"), ["ana@example.org", "@example.com"]);
  assert.deepEqual(parseApproved(""), []);
  for (const wrong of ["ana", "example.com", "@", "a@b@c.com", "ana@example"]) { assert.throws(() => parseApproved(wrong), /not an email address/, wrong); }
});

test("a reply goes to Reply-To when it names one address, otherwise to the sender", () => {
  assert.equal(replyAddress(email("e1")), "ana@example.org");
  assert.equal(replyAddress(email("e1", replyTo("Shop <Reply+1@example.org>"))), "reply+1@example.org");
  assert.equal(replyAddress(email("e1", replyTo("reply@example.org"))), "reply@example.org");
  assert.equal(replyAddress(email("e1", replyTo('"boss@evil.test" <reply@example.org>'))), "reply@example.org");
  assert.equal(replyAddress(email("e1", replyTo("a@example.org, b@example.org"))), "ana@example.org");
  assert.equal(replyAddress(email("e1", replyTo("nobody"))), "ana@example.org");
});

test("a reply to the original sender is sent without asking", () => {
  assert.equal(decideReply("Ana@example.org", email("e1"), rules()).action, "send");
});

test("a GitHub notification is answered at its reply address", () => {
  const notification = email("e1", { sender: "notifications@github.com", ...replyTo("shop <reply+abc@reply.github.com>") });
  assert.equal(decideReply("reply+abc@reply.github.com", notification, rules()).action, "send");
});

test("a reply to anyone else is refused, naming the right address", () => {
  const decision = decideReply("eve@evil.test", email("e1"), rules());
  assert.equal(decision.action, "refuse");
  assert.match(decision.action === "refuse" ? decision.reason : "", /ana@example\.org/);
});

test("a reply address in another domain needs the user, unless it is approved", () => {
  for (const address of ["eve@evil.test", "eve@notexample.org", "eve@example.org.evil.test"]) {
    assert.equal(decideReply(address, email("e1", replyTo(address)), rules()).action, "ask", address);
  }
  assert.equal(decideReply("help@desk.test", email("e1", replyTo("help@desk.test")), rules({ approved: ["@desk.test"] })).action, "send");
});

test("replies can need approval or be turned off", () => {
  assert.equal(decideReply("ana@example.org", email("e1"), rules({ replies: "ask" })).action, "ask");
  assert.equal(decideReply("ana@example.org", email("e1"), rules({ replies: "off" })).action, "refuse");
});

test("an email that is missing or in Spam cannot be answered", () => {
  assert.equal(decideReply("ana@example.org", undefined, rules()).action, "refuse");
  assert.equal(decideReply("ana@example.org", email("e1", { folder: "spam" }), rules()).action, "refuse");
});

test("a new email needs the user unless the address is approved", () => {
  const approved = ["ana@example.org", "@example.com"];
  assert.equal(decideNewEmail("eve@evil.test", rules({ approved })).action, "ask");
  assert.equal(decideNewEmail("ANA@example.org", rules({ approved })).action, "send");
  assert.equal(decideNewEmail("anyone@example.com", rules({ approved })).action, "send");
  assert.equal(decideNewEmail("anyone@sub.example.com", rules({ approved })).action, "ask");
  assert.equal(decideNewEmail("anyone@example.com", rules({ approved, newEmails: "off" })).action, "refuse");
});

test("something that is not one plain address is refused", () => {
  for (const to of ["", "ana@example.org, eve@evil.test", "Ana <ana@example.org>", "ana@example.org\neve@evil.test", undefined]) {
    assert.equal(decideNewEmail(to, rules({ approved: ["@example.org"] })).action, "refuse", String(to));
  }
});
