import { convert } from "html-to-text";
import { Parser } from "htmlparser2";
import type { InboxMessage } from "@ranalubis/pi-inbox/contract";
import type { Account } from "./account.ts";
import { singleAddress } from "./address.ts";
import type { Email } from "./mail-server.ts";

export const SOURCE = "email";
const HOW_TO_ANSWER =
  'Read the mail skill before you answer. The user approves every email before it is sent. Then call send_reply on the MCP server "email" with every field of the ref and your answer as bodyHtml.';
const MAX_BODY_CHARS = 200_000;
const MAX_SUBJECT_CHARS = 300;
/** Deeper HTML overflows the stack of html-to-text or keeps it busy for minutes. */
const MAX_NESTING = 500;
const PARSE_CHUNK_CHARS = 4_096;
const HTML = /<!doctype html|<\/?(?:html|head|body|div|p|br|hr|table|tr|td|span|a|b|i|strong|em|ul|ol|li|h[1-6]|img|pre|code|blockquote|style|script)(?:\s[^<>]*)?\/?>/i;

function isNestedTooDeeply(html: string): boolean {
  let depth = 0, deepest = 0;
  const parser = new Parser({
    onopentagname: () => { deepest = Math.max(deepest, ++depth); },
    onclosetag: () => { depth--; },
  });
  for (let start = 0; start < html.length && deepest <= MAX_NESTING; start += PARSE_CHUNK_CHARS) {
    parser.write(html.slice(start, start + PARSE_CHUNK_CHARS));
  }
  return deepest > MAX_NESTING;
}

/** The readable text, or the body as it is when it is no HTML or too deeply nested to convert. */
export function plainText(body: string): string {
  if (!HTML.test(body) || isNestedTooDeeply(body)) { return body; }
  return convert(body, {
    wordwrap: false,
    selectors: [{ selector: "a", options: { hideLinkHrefIfSameAsText: true } }, { selector: "img", format: "skip" }],
  });
}

function shortened(text: string): string {
  return text.length <= MAX_BODY_CHARS ? text : `${text.slice(0, MAX_BODY_CHARS)}\n\n[This email was shortened. Read all of it with get_email.]`;
}

function fileList(attachments: Email["attachments"]): string {
  const files = attachments.map(({ filename, type, size }) => `- ${filename} (${type}, ${Math.max(1, Math.round(size / 1024))} KB)`);
  return files.length > 0 ? `Attachments, which can be opened only on the web page:\n${files.join("\n")}` : "";
}

function replySubject(subject: string): string {
  const short = subject.trim().slice(0, MAX_SUBJECT_CHARS);
  return /^re:/i.test(short) ? short : `Re: ${short}`;
}

export function replyAddress({ sender, headers }: Email): string {
  const replyTo = headers.find(({ key }) => key.toLowerCase() === "reply-to")?.value;
  return (replyTo && singleAddress(replyTo)) || sender.toLowerCase();
}

export function inboxMessage(email: Email, { server, mailbox }: Account): InboxMessage {
  const copies = email.cc ? `Cc: ${email.cc}` : "";
  return {
    source: SOURCE,
    kind: "email",
    id: email.id,
    title: email.subject.trim() || "(no subject)",
    body: [copies, shortened(plainText(email.body)), fileList(email.attachments)].filter(Boolean).join("\n\n"),
    sender: email.sender,
    occurredAt: email.date,
    url: `${server.serverUrl}/mailbox/${encodeURIComponent(mailbox.address)}/emails/inbox`,
    ref: { mailboxId: mailbox.address, originalEmailId: email.id, to: replyAddress(email), subject: replySubject(email.subject) },
    note: HOW_TO_ANSWER,
  };
}
