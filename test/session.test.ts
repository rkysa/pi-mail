import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import type { ChangedEvent, ChangedState } from "@ranalubis/pi-inbox/contract";
import { AccountStore, type Account } from "../src/account.ts";
import { MailSession, type OpenMailbox } from "../src/session.ts";
import { account, nth, tempDir } from "./helpers.ts";

const projectRoot = "/work/shop";

function setup(t: TestContext, { saved = true } = {}) {
  const store = new AccountStore(tempDir(t), projectRoot);
  if (saved) { store.save(account); }
  const opened: (OpenMailbox & { account: Account; running: boolean; updated(): void })[] = [];
  const statuses: (string | undefined)[] = [], errors: string[] = [], tools: (Account | undefined)[] = [], reads: string[] = [];
  const box = { failure: undefined as Error | undefined, status: { checked: false, problem: undefined as string | undefined } };
  const session = new MailSession({
    openStore: root => { assert.equal(root, projectRoot); return store; },
    host: {
      push: () => ({ status: "accepted" }),
      setStatus: text => statuses.push(text),
      error: text => errors.push(text),
      offerTools: item => tools.push(item),
    },
    openMailbox: (item, host) => {
      const made = {
        account: item, running: false, updated: host.updated,
        source: {
          unread: async () => [], email: async () => undefined,
          setRead: async (mailbox: string, id: string, read: boolean) => { if (box.failure) { throw box.failure; } reads.push(`${mailbox} ${id} ${read}`); },
        },
        watcher: { start: () => { made.running = true; }, stop: () => { made.running = false; }, status: () => box.status },
      };
      opened.push(made);
      return made;
    },
  });
  return { session, store, opened, errors, tools, reads, box, status: () => statuses.at(-1) };
}

function change(state: ChangedState, changes: Partial<ChangedEvent> = {}) {
  let acks = 0;
  const event: ChangedEvent = { source: "email", id: "e1", state, by: "agent", ack: () => { acks++; }, ...changes };
  return { event, acks: () => acks };
}

test("the mailbox is open while this session owns the inbox, and only then", t => {
  const { session, opened, tools } = setup(t);
  assert.equal(opened.length, 0);
  session.inboxReady(projectRoot);
  assert.equal(nth(opened, 0).running, true);
  assert.deepEqual(tools, [account]);
  assert.deepEqual(session.active?.account, account);
  session.inboxClosed();
  assert.equal(nth(opened, 0).running, false);
  assert.equal(tools.at(-1), undefined);
  assert.equal(session.active, undefined);
});

test("nothing happens in a project without a mailbox", t => {
  const { session, opened, errors, status } = setup(t, { saved: false });
  session.inboxReady(projectRoot);
  assert.equal(opened.length, 0);
  assert.deepEqual(errors, []);
  assert.equal(status(), undefined);
});

test("the status line follows the connection", t => {
  const { session, opened, box, status } = setup(t);
  session.inboxReady(projectRoot);
  assert.equal(status(), "mail: connecting");
  box.status = { checked: true, problem: undefined };
  nth(opened, 0).updated();
  assert.equal(status(), "mail");
  box.status = { checked: true, problem: "The mail server cannot be reached." };
  nth(opened, 0).updated();
  assert.equal(status(), "mail: The mail server cannot be reached.");
  session.disconnect();
  assert.equal(status(), "mail: off");
});

test("read, dismissed and unread are saved on the server, then acknowledged", async t => {
  const { session, reads } = setup(t);
  session.inboxReady(projectRoot);
  for (const state of ["read", "dismissed", "unread"] as const) {
    const { event, acks } = change(state);
    await session.changed(event);
    assert.equal(acks(), 1);
  }
  assert.deepEqual(reads, ["shop@example.com e1 true", "shop@example.com e1 true", "shop@example.com e1 false"]);
});

test("a change goes to the mailbox the email came from", async t => {
  const { session, reads } = setup(t);
  session.inboxReady(projectRoot);
  await session.changed(change("read", { ref: { mailboxId: "old@example.com" } }).event);
  assert.deepEqual(reads, ["old@example.com e1 true"]);
});

test("a change that cannot be saved is not acknowledged, and other sources are ignored", async t => {
  const { session, box, reads } = setup(t);
  const early = change("read");
  await session.changed(early.event);
  assert.equal(early.acks(), 0);
  session.inboxReady(projectRoot);
  box.failure = new Error("offline");
  const failed = change("read");
  await session.changed(failed.event);
  assert.equal(failed.acks(), 0);
  box.failure = undefined;
  const other = change("read", { source: "chatto" });
  await session.changed(other.event);
  assert.equal(other.acks(), 0);
  assert.deepEqual(reads, []);
});

test("new settings replace the open mailbox", t => {
  const { session, store, opened } = setup(t);
  session.inboxReady(projectRoot);
  const next = { ...account, mailbox: { ...account.mailbox, address: "new@example.com" } };
  session.use(next, projectRoot);
  assert.equal(nth(opened, 0).running, false);
  assert.equal(nth(opened, 1).running, true);
  assert.deepEqual(store.load(), next);
});

test("settings entered for a project are not saved after the inbox moved on", t => {
  const { session, store } = setup(t);
  session.inboxReady(projectRoot);
  session.inboxClosed();
  assert.throws(() => session.use({ ...account, mailbox: { ...account.mailbox, address: "new@example.com" } }, projectRoot), /inbox/);
  assert.deepEqual(store.load(), account);
});

test("damaged settings are reported and nothing is opened", t => {
  const { session, store, opened, errors, status } = setup(t);
  writeFileSync(store.mailboxPath, "{");
  session.inboxReady(projectRoot);
  assert.equal(opened.length, 0);
  assert.match(nth(errors, 0), /\/mail setup/);
  assert.equal(status(), "mail: off");
});
