import type { InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Account } from "./account.ts";
import { inboxMessage } from "./inbox-message.ts";
import { describeError, type MailSource } from "./mail-server.ts";

export const POLL_MS = 60_000;

export interface WatcherStatus {
  /** False until the first check has finished. */
  checked: boolean;
  problem: string | undefined;
}

export interface WatcherOptions {
  account: Account;
  source: MailSource;
  push(message: InboxMessage): PushResult;
  updated(): void;
}

/** Brings unread emails into the inbox, which recognises repeats across restarts. */
export class MailWatcher {
  readonly #options: WatcherOptions;
  readonly #handled = new Set<string>();
  #status: WatcherStatus = { checked: false, problem: undefined };
  #timer: NodeJS.Timeout | undefined;
  #stopped = false;

  constructor(options: WatcherOptions) {
    this.#options = options;
  }

  start(): void {
    void this.#check();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  status(): WatcherStatus {
    return this.#status;
  }

  async #check(): Promise<void> {
    const problem = await this.#deliverUnread().then(() => undefined, describeError);
    if (this.#stopped) { return; }
    this.#status = { checked: true, problem };
    this.#options.updated();
    this.#timer = setTimeout(() => void this.#check(), POLL_MS);
  }

  async #deliverUnread(): Promise<void> {
    const { account, source } = this.#options;
    const { address } = account.mailbox;
    const waiting = (await source.unread(address)).filter(id => !this.#handled.has(id));
    for (const id of waiting) {
      if (this.#stopped) { return; }
      const email = await source.email(address, id);
      if (this.#stopped) { return; }
      if (email?.folder !== "inbox") { continue; }
      const result = this.#options.push(inboxMessage(email, account));
      if (result.status === "closed") { return; }
      if (result.status === "failed") { throw new Error(`The inbox could not store an email: ${result.reason}`); }
      this.#handled.add(id);
    }
  }
}
