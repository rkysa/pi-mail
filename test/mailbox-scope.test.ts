import assert from "node:assert/strict";
import { test } from "node:test";
import { outsideMailbox } from "../src/mailbox-scope.ts";

const own = "shop@example.com";

test("the email tools work with the project's own mailbox", () => {
  for (const tool of ["get_email", "send_reply", "send_email"]) { assert.equal(outsideMailbox(`mcp__email__${tool}`, { mailboxId: own }, own), undefined); }
});

test("no email tool reaches another mailbox, not even one added later", () => {
  for (const tool of ["get_email", "send_email", "some_future_tool"]) {
    for (const input of [{ mailboxId: "boss@example.com" }, {}]) { assert.match(outsideMailbox(`mcp__email__${tool}`, input, own) ?? "", /shop@example\.com/); }
  }
});

test("other tools are left alone", () => {
  assert.equal(outsideMailbox("bash", { command: "ls" }, own), undefined);
  assert.equal(outsideMailbox("mcp__email_other__send_email", {}, own), undefined);
});
