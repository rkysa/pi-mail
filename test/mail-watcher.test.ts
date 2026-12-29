import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Email } from "../src/mail-server.ts";
import { MailWatcher, POLL_MS } from "../src/mail-watcher.ts";
import { account, email } from "./helpers.ts";

const settle = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); } };

function setup(t: TestContext, emails: Email[]) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pushed: InboxMessage[] = [], reads: string[] = [];
  const state = { emails, answer: { status: "accepted" } as PushResult, list: async () => state.emails.map(({ id }) => id) };
  const watcher = new MailWatcher({
    account,
    source: {
      unread: mailbox => { assert.equal(mailbox, account.mailbox.address); return state.list(); },
      email: async (_mailbox, id) => { reads.push(id); return state.emails.find(item => item.id === id); },
      setRead: async () => {},
    },
    push: message => { if (state.answer.status === "accepted") { pushed.push(message); } return state.answer; },
    updated: () => {},
  });
  t.after(() => watcher.stop());
  const nextPoll = async () => { t.mock.timers.tick(POLL_MS); await settle(); };
  return { watcher, state, reads, pushed, ids: () => pushed.map(({ id }) => id), nextPoll };
}

test("unread emails arrive at once, later ones with the next check, each only once", async t => {
  const { watcher, state, ids, nextPoll } = setup(t, [email("e1"), email("e2")]);
  assert.deepEqual(watcher.status(), { checked: false, problem: undefined });
  watcher.start();
  await settle();
  assert.deepEqual(ids(), ["e1", "e2"]);
  assert.deepEqual(watcher.status(), { checked: true, problem: undefined });
  state.emails = [...state.emails, email("e3")];
  await nextPoll();
  assert.deepEqual(ids(), ["e1", "e2", "e3"]);
});

test("an email moved to Spam or deleted meanwhile is not delivered, until it is back in the inbox", async t => {
  const { watcher, state, ids, nextPoll } = setup(t, [email("e1", { folder: "spam" })]);
  state.list = async () => ["e1", "gone"];
  watcher.start();
  await settle();
  assert.deepEqual(ids(), []);
  state.emails = [email("e1")];
  await nextPoll();
  assert.deepEqual(ids(), ["e1"]);
});

test("a problem is reported, and cleared once a later check works", async t => {
  const { watcher, state, ids, nextPoll } = setup(t, [email("e1")]);
  const { list } = state;
  state.list = async () => { throw new Error("The mail server refused the access token."); };
  watcher.start();
  await settle();
  assert.match(watcher.status().problem ?? "", /refused/);
  state.list = list;
  await nextPoll();
  assert.equal(watcher.status().problem, undefined);
  assert.deepEqual(ids(), ["e1"]);
});

test("an email the inbox could not store is tried again", async t => {
  const { watcher, state, ids, nextPoll } = setup(t, [email("e1")]);
  state.answer = { status: "failed", reason: "disk full" };
  watcher.start();
  await settle();
  assert.match(watcher.status().problem ?? "", /disk full/);
  state.answer = { status: "accepted" };
  await nextPoll();
  assert.deepEqual(ids(), ["e1"]);
});

test("a refused email does not hold up the others, a closed inbox ends the check", async t => {
  const { watcher, state, reads, nextPoll } = setup(t, [email("e1"), email("e2")]);
  state.answer = { status: "invalid", reason: "too long" };
  watcher.start();
  await settle();
  assert.deepEqual(reads, ["e1", "e2"]);
  state.emails = [email("e3"), email("e4")];
  state.answer = { status: "closed" };
  await nextPoll();
  assert.deepEqual(reads, ["e1", "e2", "e3"]);
});

test("nothing is delivered after it was stopped, even from a check already on its way", async t => {
  const { watcher, state, ids, nextPoll } = setup(t, [email("e1")]);
  const answer = Promise.withResolvers<string[]>();
  state.list = () => answer.promise;
  watcher.start();
  watcher.stop();
  answer.resolve(["e1"]);
  await settle();
  await nextPoll();
  assert.deepEqual(ids(), []);
});
