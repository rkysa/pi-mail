import { domainOf, isAddress, singleAddress } from "./address.ts";
import type { Email } from "./mail-server.ts";

export const REPLY_RULES = ["send", "ask", "off"] as const;
export const NEW_EMAIL_RULES = ["ask", "off"] as const;

export interface SendingRules {
  /** `send` answers the original sender without asking. */
  replies: (typeof REPLY_RULES)[number];
  /** `ask` asks first unless the address is approved. */
  newEmails: (typeof NEW_EMAIL_RULES)[number];
  /** Addresses, or whole domains written as `@example.com`. */
  approved: string[];
}

export const DEFAULT_RULES: SendingRules = { replies: "send", newEmails: "ask", approved: [] };

export type Decision = { action: "send" } | { action: "ask"; why: string } | { action: "refuse"; reason: string };

const refuse = (reason: string): Decision => ({ action: "refuse", reason });

export function parseApproved(text: string): string[] {
  const entries = text.toLowerCase().split(/[\s,]+/).filter(Boolean);
  for (const entry of entries) {
    if (!isAddress(entry.startsWith("@") ? `x${entry}` : entry)) { throw new Error(`"${entry}" is not an email address or a domain such as @example.com.`); }
  }
  return [...new Set(entries)];
}

const isApproved = (address: string, { approved }: SendingRules): boolean =>
  approved.includes(address) || approved.includes(`@${domainOf(address)}`);

export function replyAddress({ sender, headers }: Email): string {
  const replyTo = headers.find(({ key }) => key.toLowerCase() === "reply-to")?.value;
  return (replyTo && singleAddress(replyTo)) || sender.toLowerCase();
}

function belongsToSender(address: string, sender: string): boolean {
  const domain = domainOf(address), senderDomain = domainOf(sender);
  return domain === senderDomain || domain.endsWith(`.${senderDomain}`);
}

export function decideReply(to: unknown, original: Email | undefined, rules: SendingRules): Decision {
  if (rules.replies === "off") { return refuse("Sending replies is turned off for this project. Use draft_reply, and the user sends it."); }
  if (!original || original.folder === "spam") { return refuse("The original email was not found in this project's mailbox."); }
  const address = replyAddress(original);
  if (typeof to !== "string" || to.toLowerCase() !== address) { return refuse(`A reply may only go to ${address}. To write to someone else, use send_email.`); }
  if (!isAddress(address)) { return refuse("The original email has no usable reply address."); }
  if (rules.replies === "ask") { return { action: "ask", why: "This project asks before every reply." }; }
  if (belongsToSender(address, original.sender) || isApproved(address, rules)) { return { action: "send" }; }
  return { action: "ask", why: `${original.sender} wants replies sent to another domain.` };
}

export function decideNewEmail(to: unknown, rules: SendingRules): Decision {
  if (rules.newEmails === "off") { return refuse("Sending new emails is turned off for this project. Use create_draft, and the user sends it."); }
  if (!isAddress(to)) { return refuse("The recipient must be one plain email address."); }
  return isApproved(to.toLowerCase(), rules) ? { action: "send" } : { action: "ask", why: "This address is not on the project's approved list." };
}
