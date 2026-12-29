import assert from "node:assert/strict";
import { test } from "node:test";
import { askForAccount, type Questions } from "../src/setup.ts";
import { account, nth } from "./helpers.ts";

type Answer = string | number | undefined;

function answering(...answers: Answer[]) {
  const asked: { title: string; options: string[] }[] = [];
  const next = (title: string, options: string[] = []) => { asked.push({ title, options }); assert.ok(answers.length > 0, `unexpected question: ${title}`); return answers.shift(); };
  const questions: Questions = {
    input: async title => next(title) as string | undefined,
    secret: async title => next(title) as string | undefined,
    select: async (title, options) => { const answer = next(title, options); return typeof answer === "number" ? nth(options, answer) : undefined; },
  };
  return { questions, asked, left: answers };
}

const lists = (...addresses: string[]) => async () => addresses;

test("a first setup asks for the server, the token and the mailbox", async () => {
  const { questions, asked, left } = answering("https://inbox.example.com/mcp", "id.access", "secret", 1);
  const result = await askForAccount(questions, {}, lists("blog@example.com", "shop@example.com"));
  assert.deepEqual(result, account);
  assert.deepEqual(nth(asked, 3).options, ["blog@example.com", "shop@example.com"]);
  assert.deepEqual(left, []);
});

test("empty answers keep what is saved", async () => {
  const { questions } = answering("", "", "", 0);
  assert.deepEqual(await askForAccount(questions, account, lists("shop@example.com")), account);
});

test("a saved token is never sent to a different server", async () => {
  const { questions, asked } = answering("https://other.example.com", "", "");
  await assert.rejects(askForAccount(questions, account, async () => assert.fail("the token was used")), /token/i);
  assert.doesNotMatch(nth(asked, 1).title, /empty keeps/);
});

test("the saved secret is not shown, a saved command may be", async () => {
  const { questions, asked } = answering("", "", undefined);
  await askForAccount(questions, account, lists());
  assert.ok(asked.every(({ title }) => !title.includes("secret)") && !/keeps secret\b/.test(title)));
});

test("cancelling any question changes nothing", async () => {
  const answers = ["https://inbox.example.com", "id.access", "secret", 0];
  for (let count = 0; count < answers.length; count++) {
    const { questions } = answering(...answers.slice(0, count), undefined);
    assert.equal(await askForAccount(questions, {}, lists("shop@example.com")), undefined, `cancelled at ${count}`);
  }
});

test("a server without mailboxes says what to do", async () => {
  const { questions } = answering("https://inbox.example.com", "id.access", "secret");
  await assert.rejects(askForAccount(questions, {}, lists()), /create a mailbox/i);
});
