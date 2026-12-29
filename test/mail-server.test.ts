import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { MailServer } from "../src/mail-server.ts";
import { tempDir } from "./helpers.ts";

type Handler = (request: IncomingMessage, response: ServerResponse) => void;
const json = (response: ServerResponse, value: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };

async function serve(t: TestContext, handler: Handler, clientSecret = "secret") {
  const requests: string[] = [];
  const http = createServer((request, response) => { requests.push(`${request.method} ${request.url}`); handler(request, response); });
  await new Promise<void>(done => { http.listen(0, "127.0.0.1", done); });
  t.after(() => { http.closeAllConnections(); http.close(); });
  const serverUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return { server: new MailServer({ serverUrl, clientId: "id.access", clientSecret }), requests };
}

test("it sends the access token and lists mailboxes", async t => {
  const { server } = await serve(t, (request, response) => {
    assert.equal(request.headers["cf-access-client-id"], "id.access");
    assert.equal(request.headers["cf-access-client-secret"], "secret");
    json(response, [{ id: "shop@example.com", email: "shop@example.com" }]);
  });
  assert.deepEqual(await server.mailboxes(), ["shop@example.com"]);
});

test("a credential command runs once, and again after the token is refused", async t => {
  const file = join(tempDir(t), "secret");
  writeFileSync(file, "old\n");
  const { server, requests } = await serve(t, (request, response) => {
    if (request.headers["cf-access-client-secret"] === "new") { json(response, []); } else { json(response, {}, 401); }
  }, `!cat '${file}'`);
  await assert.rejects(server.mailboxes(), /refused the access token/);
  writeFileSync(file, "new\n");
  await server.mailboxes();
  writeFileSync(file, "unused\n");
  await server.mailboxes();
  assert.equal(requests.length, 3);
});

test("a failing credential command is reported without its output", async t => {
  const { server, requests } = await serve(t, (_request, response) => json(response, []), "!echo hunter2; echo hunter2 >&2; exit 3");
  await assert.rejects(server.mailboxes(), (error: Error) => /command/.test(error.message) && !error.message.includes("hunter2"));
  assert.equal(requests.length, 0);
});

test("a login page or another website is recognised", async t => {
  const login = await serve(t, (_request, response) => { response.writeHead(302, { location: "https://team.cloudflareaccess.com/" }).end(); });
  await assert.rejects(login.server.mailboxes(), /browser login/);
  const website = await serve(t, (_request, response) => { response.writeHead(200, { "content-type": "text/html" }).end("<html>"); });
  await assert.rejects(website.server.mailboxes(), /not an Agentic Inbox/);
});

test("all unread inbox emails are listed oldest first, over several pages", async t => {
  const all = Array.from({ length: 130 }, (_, index) => ({ id: `e${index}` }));
  const { server } = await serve(t, (request, response) => {
    const query = new URL(request.url!, "http://x").searchParams;
    assert.equal(query.get("folder"), "inbox");
    assert.equal(query.get("is_read"), "false");
    const start = (Number(query.get("page")) - 1) * 100;
    json(response, { emails: all.slice(start, start + 100), totalCount: all.length });
  });
  const ids = await server.unread("shop@example.com");
  assert.equal(ids.length, 130);
  assert.equal(ids[0], "e129");
  assert.equal(ids.at(-1), "e0");
});

test("an email is read with its headers and attachments", async t => {
  const { server, requests } = await serve(t, (_request, response) => json(response, {
    id: "e1", folder_id: "inbox", subject: null, sender: "ana@example.org", cc: null, date: "2026-12-29T10:00:00.000Z", body: "Hi",
    raw_headers: JSON.stringify([{ key: "reply-to", value: "r@example.org" }]), attachments: [{ id: "a1", filename: "bill.pdf", mimetype: "application/pdf", size: 2048 }],
  }));
  const found = await server.email("shop@example.com", "e1");
  assert.deepEqual(found, {
    id: "e1", folder: "inbox", subject: "", sender: "ana@example.org", cc: undefined, date: "2026-12-29T10:00:00.000Z", body: "Hi",
    headers: [{ key: "reply-to", value: "r@example.org" }], attachments: [{ filename: "bill.pdf", type: "application/pdf", size: 2048 }],
  });
  assert.deepEqual(requests, ["GET /api/v1/mailboxes/shop%40example.com/emails/e1"]);
});

test("a deleted email is missing, not an error", async t => {
  const { server } = await serve(t, (_request, response) => json(response, { error: "Email not found" }, 404));
  assert.equal(await server.email("shop@example.com", "e1"), undefined);
  await server.setRead("shop@example.com", "e1", true);
});

test("an email id cannot reach another address on the server", async t => {
  const { server, requests } = await serve(t, (_request, response) => json(response, {}, 404));
  for (const id of ["../../boss@example.com/emails/e1", "..", "."]) { assert.equal(await server.email("shop@example.com", id), undefined); }
  assert.ok(requests.every(request => request.startsWith("GET /api/v1/mailboxes/shop%40example.com/emails/")), requests.join("\n"));
});

test("read and unread are saved on the server", async t => {
  const bodies: string[] = [];
  const { server } = await serve(t, (request, response) => {
    assert.equal(request.method, "PUT");
    request.on("data", chunk => bodies.push(String(chunk))).on("end", () => json(response, {}));
  });
  await server.setRead("shop@example.com", "e1", true);
  await server.setRead("shop@example.com", "e1", false);
  assert.deepEqual(bodies, ['{"read":true}', '{"read":false}']);
});

test("a server error names the status", async t => {
  const { server } = await serve(t, (_request, response) => json(response, {}, 500));
  await assert.rejects(server.unread("shop@example.com"), /500/);
});
