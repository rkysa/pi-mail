import type { ServerAccess } from "./account.ts";
import { resolvedAccessHeaders, type AccessHeaders } from "./credentials.ts";

const PAGE_SIZE = 100;
const TIMEOUT_MS = 20_000;

export interface Email {
  id: string;
  folder: string;
  subject: string;
  sender: string;
  cc: string | undefined;
  date: string;
  /** HTML, or plain text when the email had no HTML part. */
  body: string;
  headers: { key: string; value: string }[];
  attachments: { filename: string; type: string; size: number }[];
}

export interface MailSource {
  /** IDs of the unread emails in the Inbox folder, oldest first. */
  unread(mailbox: string): Promise<string[]>;
  email(mailbox: string, id: string): Promise<Email | undefined>;
  setRead(mailbox: string, id: string, read: boolean): Promise<void>;
}

interface EmailRecord {
  id: string;
  folder_id: string;
  subject: string | null;
  sender: string | null;
  cc: string | null;
  date: string;
  body: string | null;
  raw_headers: string | null;
  attachments?: { filename: string; mimetype: string; size: number }[];
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) { return String(error); }
  if (error.name === "TimeoutError") { return "The mail server did not answer in time."; }
  return error instanceof TypeError && error.message === "fetch failed" ? "The mail server cannot be reached." : error.message;
}

function toEmail(record: EmailRecord): Email {
  return {
    id: record.id,
    folder: record.folder_id,
    subject: record.subject ?? "",
    sender: record.sender ?? "",
    cc: record.cc ?? undefined,
    date: record.date,
    body: record.body ?? "",
    headers: record.raw_headers ? JSON.parse(record.raw_headers) as Email["headers"] : [],
    attachments: (record.attachments ?? []).map(({ filename, mimetype, size }) => ({ filename, type: mimetype, size })),
  };
}

const mailboxPath = (mailbox: string): string => `/${encodeURIComponent(mailbox)}`;
const emailPath = (mailbox: string, id: string): string => `${mailboxPath(mailbox)}/emails/${id}`;
const isEmailId = (id: string): boolean => /^[\w-]+$/.test(id);

export class MailServer implements MailSource {
  readonly #access: ServerAccess;
  #headers: Promise<AccessHeaders> | undefined;

  constructor(access: ServerAccess) {
    this.#access = access;
  }

  async mailboxes(): Promise<string[]> {
    const found = await this.#json<{ id: string }[]>("");
    if (!Array.isArray(found)) { throw new Error("The mail server has no mailbox list."); }
    return found.map(({ id }) => id);
  }

  async unread(mailbox: string): Promise<string[]> {
    const ids = new Set<string>();
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({ folder: "inbox", is_read: "false", limit: String(PAGE_SIZE), page: String(page) });
      const result = await this.#json<{ emails: { id: string }[] }>(`${mailboxPath(mailbox)}/search?${query}`);
      if (!result) { throw new Error(`The mailbox ${mailbox} does not exist.`); }
      for (const { id } of result.emails) { ids.add(id); }
      if (result.emails.length < PAGE_SIZE) { return [...ids].reverse(); }
    }
  }

  async email(mailbox: string, id: string): Promise<Email | undefined> {
    if (!isEmailId(id)) { return undefined; }
    const record = await this.#json<EmailRecord>(emailPath(mailbox, id));
    return record && toEmail(record);
  }

  /** An email that no longer exists needs no change. */
  async setRead(mailbox: string, id: string, read: boolean): Promise<void> {
    if (!isEmailId(id)) { return; }
    await this.#json(emailPath(mailbox, id), { method: "PUT", body: JSON.stringify({ read }) });
  }

  /** Undefined when the server says it does not exist. */
  async #json<T>(path: string, init: { method?: string; body?: string } = {}): Promise<T | undefined> {
    const response = await fetch(`${this.#access.serverUrl}/api/v1/mailboxes${path}`, {
      ...init,
      headers: { ...await this.#accessHeaders(), Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      this.#headers = undefined;
      throw new Error("The mail server refused the access token.");
    }
    if (response.status >= 300 && response.status < 400) { throw new Error("The mail server asks for a browser login. Allow the service token in Cloudflare Access."); }
    if (response.status >= 500) { throw new Error(`The mail server failed with status ${response.status}.`); }
    if (!response.headers.get("content-type")?.includes("application/json")) { throw new Error("That address is not an Agentic Inbox server."); }
    if (response.status === 404) { return undefined; }
    if (!response.ok) { throw new Error(`The mail server answered with status ${response.status}.`); }
    return await response.json() as T;
  }

  #accessHeaders(): Promise<AccessHeaders> {
    if (!this.#headers) {
      const headers = resolvedAccessHeaders(this.#access);
      this.#headers = headers;
      headers.catch(() => { this.#headers = undefined; });
    }
    return this.#headers;
  }
}
