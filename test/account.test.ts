import assert from "node:assert/strict";
import { statSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { AccountStore, credential, serverOrigin } from "../src/account.ts";
import { account, tempDir } from "./helpers.ts";

test("the address may be the MCP address, but must be encrypted", () => {
  assert.equal(serverOrigin("https://inbox.example.com/mcp"), "https://inbox.example.com");
  assert.equal(serverOrigin(" inbox.example.com "), "https://inbox.example.com");
  assert.equal(serverOrigin("http://localhost:8787"), "http://localhost:8787");
  assert.throws(() => serverOrigin("http://inbox.example.com"), /https/);
  assert.throws(() => serverOrigin("https://me:pw@inbox.example.com"), /username/);
  assert.throws(() => serverOrigin("ftp://inbox.example.com"), /web address/);
});

test("a credential is the plain value or a command", () => {
  assert.equal(credential(" abc-1.access "), "abc-1.access");
  assert.equal(credential("!security find-generic-password -w"), "!security find-generic-password -w");
  for (const wrong of ["", "!", "! ", "${TOKEN}", "a b", "a\nb"]) { assert.throws(() => credential(wrong), /token/i, JSON.stringify(wrong)); }
});

test("the token is shared by projects, the mailbox and rules are not", t => {
  const agentDir = tempDir(t);
  const shop = new AccountStore(agentDir, "/work/shop"), blog = new AccountStore(agentDir, "/work/blog");
  assert.equal(shop.load(), undefined);
  shop.save(account);
  assert.deepEqual(shop.load(), account);
  assert.deepEqual(blog.server(), account.server);
  assert.equal(blog.load(), undefined);
});

test("only the user can read the saved files", t => {
  const store = new AccountStore(tempDir(t), "/work/shop");
  store.save(account);
  for (const path of [store.serverPath, store.mailboxPath]) { assert.equal(statSync(path).mode & 0o777, 0o600); }
});

test("a project can be forgotten with or without the shared token", t => {
  const store = new AccountStore(tempDir(t), "/work/shop");
  store.save(account);
  store.forgetMailbox();
  assert.equal(store.load(), undefined);
  assert.deepEqual(store.server(), account.server);
  store.forgetServer();
  assert.equal(store.server(), undefined);
});

test("a damaged file, or one with unknown rules, is refused rather than guessed", t => {
  const store = new AccountStore(tempDir(t), "/work/shop");
  store.save(account);
  for (const text of ["{", "null", JSON.stringify({ address: "shop@example.com" }), JSON.stringify({ address: "shop@example.com", rules: { replies: "always", newEmails: "ask", approved: [] } })]) {
    writeFileSync(store.mailboxPath, text);
    assert.throws(() => store.load(), /\/mail setup/);
  }
});
