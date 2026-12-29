import { createHash } from "node:crypto";
import { basename, join } from "node:path";
import { isAddress } from "./address.ts";
import { PrivateFile } from "./private-file.ts";
import { NEW_EMAIL_RULES, parseApproved, REPLY_RULES, type SendingRules } from "./rules.ts";

/** Shared by all projects. A credential is the value itself, or `!command` that prints it. */
export interface ServerAccess {
  serverUrl: string;
  clientId: string;
  clientSecret: string;
}

export interface Mailbox {
  address: string;
  rules: SendingRules;
}

export interface Account {
  server: ServerAccess;
  mailbox: Mailbox;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function serverOrigin(input: string): string {
  const text = input.trim();
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  if (!url?.hostname || !["http:", "https:"].includes(url.protocol)) { throw new Error("That is not a web address."); }
  if (url.username || url.password) { throw new Error("The address must not contain a username or password."); }
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) { throw new Error("The address must start with https, otherwise the token is sent unencrypted."); }
  return url.origin;
}

export const isPlainCredential = (text: string): boolean => /^[\w.-]+$/.test(text);

export function credential(input: string): string {
  const text = input.trim();
  if (!isPlainCredential(text) && !/^!\s*\S/.test(text)) {
    throw new Error("An access token value may contain only letters, digits, dots, hyphens and underscores, or be a command starting with an exclamation mark.");
  }
  return text;
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown): T => {
  const found = allowed.find(item => item === value);
  if (found === undefined) { throw new Error("unknown sending rule"); }
  return found;
};

function parseServer(value: unknown): ServerAccess {
  const { serverUrl, clientId, clientSecret } = value as Record<keyof ServerAccess, string>;
  return { serverUrl: serverOrigin(serverUrl), clientId: credential(clientId), clientSecret: credential(clientSecret) };
}

function parseMailbox(value: unknown): Mailbox {
  const { address, rules } = value as { address: unknown; rules: Record<keyof SendingRules, unknown> };
  if (!isAddress(address) || !Array.isArray(rules.approved)) { throw new Error("incomplete mailbox"); }
  return {
    address,
    rules: {
      replies: oneOf(REPLY_RULES, rules.replies),
      newEmails: oneOf(NEW_EMAIL_RULES, rules.newEmails),
      approved: parseApproved(rules.approved.join(" ")),
    },
  };
}

function projectDirectory(projectRoot: string): string {
  const name = basename(projectRoot).replace(/[^\w.-]+/g, "-") || "project";
  return `${name}-${createHash("sha256").update(projectRoot).digest("hex").slice(0, 10)}`;
}

export class AccountStore {
  readonly #server: PrivateFile<ServerAccess>;
  readonly #mailbox: PrivateFile<Mailbox>;

  constructor(agentDir: string, projectRoot: string) {
    const directory = join(agentDir, "mail");
    this.#server = new PrivateFile(join(directory, "server.json"), parseServer);
    this.#mailbox = new PrivateFile(join(directory, projectDirectory(projectRoot), "mailbox.json"), parseMailbox);
  }

  get serverPath(): string { return this.#server.path; }
  get mailboxPath(): string { return this.#mailbox.path; }

  load(): Account | undefined {
    const mailbox = this.#mailbox.load();
    const server = mailbox && this.#server.load();
    return server && { server, mailbox };
  }

  server(): ServerAccess | undefined {
    return this.#server.load();
  }

  save({ server, mailbox }: Account): void {
    this.#server.save(server);
    this.#mailbox.save(mailbox);
  }

  saveMailbox(mailbox: Mailbox): void {
    this.#mailbox.save(mailbox);
  }

  forgetMailbox(): void {
    this.#mailbox.remove();
  }

  forgetServer(): void {
    this.#server.remove();
  }
}
