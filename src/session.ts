import type { ChangedEvent, InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Account, AccountStore } from "./account.ts";
import { SOURCE } from "./inbox-message.ts";
import { MailServer, type MailSource } from "./mail-server.ts";
import { MailWatcher, type WatcherStatus } from "./mail-watcher.ts";

export const NO_INBOX = "This session does not own the project's inbox. Install pi-inbox, or use /inbox take in this session.";

export interface MailboxHost {
  push(message: InboxMessage): PushResult;
  updated(): void;
}

export interface OpenMailbox {
  source: MailSource;
  watcher: Pick<MailWatcher, "start" | "stop" | "status">;
}

export interface SessionHost {
  push(message: InboxMessage): PushResult;
  setStatus(text: string | undefined): void;
  error(text: string): void;
  /** Gives the agent the email tools, or takes them away when no mailbox is open. */
  offerTools(account: Account | undefined): void;
}

export interface SessionOptions {
  openStore(projectRoot: string): AccountStore;
  host: SessionHost;
  openMailbox?: (account: Account, host: MailboxHost) => OpenMailbox;
}

export interface ActiveMailbox extends OpenMailbox {
  account: Account;
}

function openMailbox(account: Account, host: MailboxHost): OpenMailbox {
  const source = new MailServer(account.server);
  return { source, watcher: new MailWatcher({ account, source, push: message => host.push(message), updated: () => host.updated() }) };
}

export function statusLine({ checked, problem }: WatcherStatus): string {
  if (!checked) { return "mail: connecting"; }
  return problem ? `mail: ${problem}` : "mail";
}

/** Follows ownership of the inbox: the mailbox is watched only while this session owns it. */
export class MailSession {
  readonly #options: Required<SessionOptions>;
  #project: { root: string; store: AccountStore } | undefined;
  #active: ActiveMailbox | undefined;

  constructor(options: SessionOptions) {
    this.#options = { openMailbox, ...options };
  }

  get active(): ActiveMailbox | undefined { return this.#active; }
  get projectRoot(): string | undefined { return this.#project?.root; }
  get store(): AccountStore | undefined { return this.#project?.store; }

  inboxReady(projectRoot: string): void {
    this.#project = { root: projectRoot, store: this.#options.openStore(projectRoot) };
    try {
      this.connect();
    } catch (error) {
      this.#options.host.error(error instanceof Error ? error.message : String(error));
      this.showStatus();
    }
  }

  inboxClosed(): void {
    this.#close();
    this.#project = undefined;
    this.showStatus();
  }

  async changed(event: ChangedEvent): Promise<void> {
    if (event.source !== SOURCE || !this.#active) { return; }
    const { source, account } = this.#active;
    const mailbox = typeof event.ref?.mailboxId === "string" ? event.ref.mailboxId : account.mailbox.address;
    try {
      await source.setRead(mailbox, event.id, event.state !== "unread");
      event.ack();
    } catch {
      // The inbox repeats the event until it is acknowledged.
    }
  }

  connect(): boolean {
    const account = this.store?.load();
    this.#close();
    if (account) { this.#open(account); }
    this.showStatus();
    return account !== undefined;
  }

  disconnect(): boolean {
    const wasOpen = this.#close();
    this.showStatus();
    return wasOpen;
  }

  /** `projectRoot` is the project the settings were entered for. */
  use(account: Account, projectRoot: string): void {
    if (this.#project?.root !== projectRoot) { throw new Error(NO_INBOX); }
    this.#project.store.save(account);
    this.connect();
  }

  showStatus(): void {
    this.#options.host.setStatus(this.#statusText());
  }

  #statusText(): string | undefined {
    if (this.#active) { return statusLine(this.#active.watcher.status()); }
    return this.#hasMailbox() ? "mail: off" : undefined;
  }

  #hasMailbox(): boolean {
    try {
      return this.store?.load() !== undefined;
    } catch {
      return true;
    }
  }

  #open(account: Account): void {
    const { host, openMailbox: open } = this.#options;
    const opened = open(account, {
      push: message => host.push(message),
      updated: () => { if (this.#active?.watcher === opened.watcher) { this.showStatus(); } },
    });
    this.#active = { ...opened, account };
    host.offerTools(account);
    opened.watcher.start();
  }

  #close(): boolean {
    const active = this.#active;
    this.#active = undefined;
    if (!active) { return false; }
    active.watcher.stop();
    this.#options.host.offerTools(undefined);
    return true;
  }
}
