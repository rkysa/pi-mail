import assert from "node:assert/strict";
import { test } from "node:test";
import { askForAccount, askForRules, type Questions } from "../src/setup.ts";
import { DEFAULT_RULES } from "../src/rules.ts";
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
const RULES = [0, 0, ""] as const;

test("a first setup asks for the server, the token, the mailbox and the rules", async () => {
  const { questions, asked, left } = answering("https://inbox.example.com/mcp", "id.access", "secret", 1, 0, 0, "@example.org");
  const result = await askForAccount(questions, {}, lists("blog@example.com", "shop@example.com"));
  assert.deepEqual(result, { ...account, mailbox: { ...account.mailbox, rules: { ...DEFAULT_RULES, approved: ["@example.org"] } } });
  assert.deepEqual(nth(asked, 3).options, ["blog@example.com", "shop@example.com"]);
  assert.deepEqual(left, []);
});

test("empty answers keep what is saved", async () => {
  const { questions } = answering("", "", "", 0, ...RULES);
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
  const answers = ["https://inbox.example.com", "id.access", "secret", 0, 0, 0, ""];
  for (let count = 0; count < answers.length; count++) {
    const { questions } = answering(...answers.slice(0, count), undefined);
    assert.equal(await askForAccount(questions, {}, lists("shop@example.com")), undefined, `cancelled at ${count}`);
  }
});

test("a server without mailboxes says what to do", async () => {
  const { questions } = answering("https://inbox.example.com", "id.access", "secret");
  await assert.rejects(askForAccount(questions, {}, lists()), /create a mailbox/i);
});

test("the rules in use are listed first, and approved addresses can be kept or cleared", async () => {
  const saved = { replies: "off", newEmails: "ask", approved: ["ana@example.org"] } as const;
  const current = { ...saved, approved: [...saved.approved] };
  const keep = answering(0, 0, "");
  assert.deepEqual(await askForRules(keep.questions, current), current);
  assert.match(nth(nth(keep.asked, 0).options, 0), /current/);
  assert.match(nth(keep.asked, 2).title, /ana@example\.org/);
  assert.deepEqual((await askForRules(answering(0, 0, "none").questions, current))?.approved, []);
  assert.deepEqual((await askForRules(answering(0, 0, "bob@example.org").questions, current))?.approved, ["bob@example.org"]);
});

test("without new emails there is no list of approved addresses to ask for", async () => {
  const { questions, left } = answering(0, 1);
  assert.equal((await askForRules(questions, DEFAULT_RULES))?.newEmails, "off");
  assert.deepEqual(left, []);
});
