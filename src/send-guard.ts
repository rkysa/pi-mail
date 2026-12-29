import type { Account } from "./account.ts";
import { describeError, type MailSource } from "./mail-server.ts";
import { printable, reviewText } from "./outgoing.ts";
import { decideNewEmail, decideReply, type Decision } from "./rules.ts";

export const MCP_NAME = "email";
const TOOL_PREFIX = `mcp__${MCP_NAME}__`;

type ToolInput = Record<string, unknown>;

export interface Approver {
  hasUI: boolean;
  confirm(title: string, message: string): Promise<boolean>;
}

export interface GuardedMailbox {
  account: Account;
  source: Pick<MailSource, "email">;
}

const text = (value: unknown): string => typeof value === "string" ? value : "";
const oneLine = (value: string): string => printable(value).replace(/\s+/g, " ").trim();

/** Applies the project's sending rules to the email tools, however they are called. */
export class SendGuard {
  readonly #mailbox: () => GuardedMailbox | undefined;

  constructor(mailbox: () => GuardedMailbox | undefined) {
    this.#mailbox = mailbox;
  }

  /** Why the call must not happen, or undefined when it may. */
  async refusal(toolName: string, input: ToolInput, approver: Approver): Promise<string | undefined> {
    const mailbox = this.#mailbox();
    if (!mailbox || !toolName.startsWith(TOOL_PREFIX)) { return undefined; }
    const { address } = mailbox.account.mailbox;
    if (input.mailboxId !== address) { return `This project may only use the mailbox ${address}. Pass it as mailboxId.`; }
    const tool = toolName.slice(TOOL_PREFIX.length);
    if (tool === "delete_email") { return "Emails are not deleted from pi. Use move_email to move one to the trash."; }
    const decision = await this.#decide(tool, input, mailbox);
    switch (decision.action) {
      case "send": return undefined;
      case "refuse": return decision.reason;
      case "ask": return this.#ask(decision.why, input, approver);
    }
  }

  async #decide(tool: string, input: ToolInput, { account, source }: GuardedMailbox): Promise<Decision> {
    const { address, rules } = account.mailbox;
    if (tool === "send_email") { return decideNewEmail(input.to, rules); }
    if (tool !== "send_reply") { return { action: "send" }; }
    try {
      return decideReply(input.to, await source.email(address, text(input.originalEmailId)), rules);
    } catch (error) {
      return { action: "refuse", reason: `The reply was not sent, because the original email could not be checked: ${describeError(error)}` };
    }
  }

  async #ask(why: string, input: ToolInput, approver: Approver): Promise<string | undefined> {
    if (!approver.hasUI) { return `The email was not sent. ${why} The user cannot be asked in this session, so save a draft instead.`; }
    const message = [
      why,
      `From: ${text(input.mailboxId)}\nTo: ${oneLine(text(input.to))}\nSubject: ${oneLine(text(input.subject))}`,
      reviewText(text(input.bodyHtml)),
    ].join("\n\n");
    const approved = await approver.confirm(`Send this email to ${oneLine(text(input.to))}?`, message);
    return approved ? undefined : "The user declined to send this email. Ask what to change before you try again.";
  }
}
