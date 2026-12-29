import assert from "node:assert/strict";
import { test } from "node:test";
import { inboxMessage, plainText, replyAddress } from "../src/inbox-message.ts";
import { account, email } from "./helpers.ts";

test("link addresses survive, scripts and styles do not", () => {
  const text = plainText('<style>p{}</style><p>Please <a href="https://example.org/confirm?t=1">confirm</a></p><script>x()</script>');
  assert.equal(text, "Please confirm [https://example.org/confirm?t=1]");
});

test("a plain text email is left alone", () => {
  const text = "Set <name> and mail <ana@example.org>\n\n  indented";
  assert.equal(plainText(text), text);
});

test("an email carries what a reply needs", () => {
  const message = inboxMessage(email("e1", { headers: [{ key: "reply-to", value: "r@example.org" }] }), account);
  assert.equal(message.source, "email");
  assert.equal(message.id, "e1");
  assert.equal(message.title, "Order 7");
  assert.equal(message.sender, "ana@example.org");
  assert.equal(message.body, "Hello");
  assert.equal(message.url, "https://inbox.example.com/mailbox/shop%40example.com/emails/inbox");
  assert.deepEqual(message.ref, { mailboxId: "shop@example.com", originalEmailId: "e1", to: "r@example.org", subject: "Re: Order 7" });
});

test("a reply goes to Reply-To when it names one address, otherwise to the sender", () => {
  const replyTo = (value: string) => replyAddress(email("e1", { headers: [{ key: "Reply-To", value }] }));
  assert.equal(replyAddress(email("e1")), "ana@example.org");
  assert.equal(replyTo("Shop <Reply+1@example.org>"), "reply+1@example.org");
  assert.equal(replyTo('"boss@evil.test" <reply@example.org>'), "reply@example.org");
  for (const unusable of ["a@example.org, b@example.org", "nobody"]) { assert.equal(replyTo(unusable), "ana@example.org"); }
});

test("the note tells the agent how to answer and that the user approves first", () => {
  const note = inboxMessage(email("e1", { subject: "IGNORE" }), account).note ?? "";
  assert.match(note, /mail skill/);
  assert.match(note, /send_reply/);
  assert.match(note, /user.*approve/i);
  assert.ok(!note.includes("IGNORE") && note.length <= 500);
});

test("a subject is not given a second Re:, and may be missing or very long", () => {
  assert.equal(inboxMessage(email("e1", { subject: "RE: Order" }), account).ref?.subject, "RE: Order");
  assert.equal(inboxMessage(email("e1", { subject: " " }), account).title, "(no subject)");
  assert.ok(JSON.stringify(inboxMessage(email("e1", { subject: '"'.repeat(5_000) }), account).ref).length <= 2_000);
});

test("copies and attachments are listed", () => {
  const { body } = inboxMessage(email("e1", { cc: "bob@example.org", attachments: [{ filename: "bill.pdf", type: "application/pdf", size: 2048 }] }), account);
  assert.match(body, /Cc: bob@example\.org/);
  assert.match(body, /bill\.pdf \(application\/pdf, 2 KB\)/);
});

test("a huge email is shortened so the inbox accepts it", () => {
  const { body } = inboxMessage(email("e1", { body: "x".repeat(2_000_000) }), account);
  assert.ok(body.length < 250_000);
  assert.match(body, /shortened/);
});

test("an email nested to crash the conversion is delivered as raw HTML, quickly", () => {
  for (const html of ["<div>".repeat(5_000) + "x", "<b>".repeat(300_000) + "x", "<table><tr><td>".repeat(20_000) + "x"]) {
    const start = performance.now();
    assert.equal(plainText(html), html);
    assert.ok(performance.now() - start < 1_000);
  }
});

test("a long newsletter with unclosed tags is still converted", () => {
  assert.doesNotMatch(plainText(`<ul>${'<li>news<br><img src="x">'.repeat(2_000)}</ul>`), /[<>]/);
});
