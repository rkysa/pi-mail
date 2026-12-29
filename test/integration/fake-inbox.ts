import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";

export const MAILBOX = "shop@example.com";
const TOOLS = ["list_mailboxes", "get_email", "draft_reply", "delete_email", "send_reply", "send_email"];

export interface StoredEmail { id: string; sender: string; subject: string; body: string; read: boolean; folder_id: string; raw_headers: string; date: string }

export function stored(id: string, changes: Partial<StoredEmail> = {}): StoredEmail {
  return { id, sender: "ana@example.org", subject: "Order 7", body: "<p>Where is it?</p>", read: false, folder_id: "inbox", raw_headers: "[]", date: "2026-12-29T10:00:00.000Z", ...changes };
}

async function bodyOf(request: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) { chunks.push(chunk as Buffer); }
  return chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString()) : {};
}

/** The parts of Agentic Inbox that pi-mail uses, with its REST API and MCP server. */
export async function fakeInbox(t: TestContext, emails: StoredEmail[] = []) {
  const calls: { name: string; arguments: Record<string, unknown> }[] = [];

  function mcp(message: Record<string, any>): unknown {
    switch (message.method) {
      case "initialize": return { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } };
      case "tools/list": return { tools: TOOLS.map(name => ({ name, description: name, inputSchema: { type: "object", properties: { mailboxId: { type: "string" } }, additionalProperties: true } })) };
      case "tools/call": calls.push({ name: message.params.name, arguments: message.params.arguments }); return { content: [{ type: "text", text: "sent" }] };
      default: return {};
    }
  }

  const http = createServer(async (request, response) => {
    const answer = (value: unknown, status = 200) => { response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value)); };
    if (request.headers["cf-access-client-id"] !== "id.access" || request.headers["cf-access-client-secret"] !== "secret") { answer({}, 401); return; }
    const url = new URL(request.url!, "http://fake");
    if (url.pathname === "/mcp") {
      if (request.method !== "POST") { response.writeHead(405).end(); return; }
      const message = await bodyOf(request);
      if (message.id === undefined) { response.writeHead(202).end(); return; }
      answer({ jsonrpc: "2.0", id: message.id, result: mcp(message) });
      return;
    }
    const [mailbox, kind, id] = url.pathname.replace("/api/v1/mailboxes", "").split("/").filter(Boolean).map(decodeURIComponent);
    if (!mailbox) { answer([{ id: MAILBOX }]); return; }
    if (mailbox !== MAILBOX) { answer({ error: "Not found" }, 404); return; }
    if (kind === "search") { answer({ emails: emails.filter(email => !email.read && email.folder_id === "inbox"), totalCount: 0 }); return; }
    const email = emails.find(item => item.id === id);
    if (!email) { answer({ error: "Email not found" }, 404); return; }
    if (request.method === "PUT") { email.read = (await bodyOf(request)).read; }
    answer(email);
  });
  await new Promise<void>(done => { http.listen(0, "127.0.0.1", done); });
  t.after(() => { http.closeAllConnections(); http.close(); });
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, calls, emails };
}
