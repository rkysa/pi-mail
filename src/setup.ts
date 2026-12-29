import { credential, serverOrigin, type Account, type Mailbox, type ServerAccess } from "./account.ts";
import { DEFAULT_RULES, parseApproved, type SendingRules } from "./rules.ts";

/** Every question resolves to undefined when the user cancels it. */
export interface Questions {
  input(title: string, placeholder: string): Promise<string | undefined>;
  secret(title: string): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
}

type Labels<T extends string> = Record<T, string>;

const REPLY_LABELS: Labels<SendingRules["replies"]> = {
  send: "Send without asking, only to the original sender",
  ask: "Ask me before every reply",
  off: "Drafts only, I send them myself",
};

const NEW_EMAIL_LABELS: Labels<SendingRules["newEmails"]> = {
  ask: "Ask me first, except for addresses I approve",
  off: "Drafts only, I send them myself",
};

async function choose<T extends string>(questions: Questions, title: string, labels: Labels<T>, current: T): Promise<T | undefined> {
  const values = [current, ...(Object.keys(labels) as T[]).filter(value => value !== current)];
  const options = values.map(value => value === current ? `${labels[value]} (current)` : labels[value]);
  const answer = await questions.select(title, options);
  return answer === undefined ? undefined : values[options.indexOf(answer)];
}

async function askForApproved(questions: Questions, current: string[]): Promise<string[] | undefined> {
  const kept = current.length > 0 ? `empty keeps ${current.join(", ")}; "none" clears the list` : "empty for none";
  const answer = (await questions.input(`Addresses agents may write to without asking (${kept})`, "ana@example.com, @example.org"))?.trim();
  if (answer === undefined) { return undefined; }
  if (answer === "") { return current; }
  return answer.toLowerCase() === "none" ? [] : parseApproved(answer);
}

export async function askForRules(questions: Questions, current: SendingRules): Promise<SendingRules | undefined> {
  const replies = await choose(questions, "Replies", REPLY_LABELS, current.replies);
  if (!replies) { return undefined; }
  const newEmails = await choose(questions, "New emails", NEW_EMAIL_LABELS, current.newEmails);
  if (!newEmails) { return undefined; }
  const approved = newEmails === "off" ? current.approved : await askForApproved(questions, current.approved);
  return approved && { replies, newEmails, approved };
}

async function askForCredential(ask: (title: string) => Promise<string | undefined>, name: string, saved: string | undefined): Promise<string | undefined> {
  const answer = await ask(saved ? `${name} (empty keeps the saved one)` : `${name}, or !command that prints it`);
  return answer === undefined ? undefined : credential(answer.trim() || (saved ?? ""));
}

async function askForServer(questions: Questions, saved: ServerAccess | undefined): Promise<ServerAccess | undefined> {
  const address = await questions.input(saved ? `Agentic Inbox address (empty keeps ${saved.serverUrl})` : "Agentic Inbox address", "https://inbox.example.com");
  if (address === undefined || !(address.trim() || saved)) { return undefined; }
  const serverUrl = address.trim() ? serverOrigin(address) : saved!.serverUrl;
  const token = saved?.serverUrl === serverUrl ? saved : undefined;
  const clientId = await askForCredential(title => questions.input(title, "….access"), "Access client ID", token?.clientId);
  if (clientId === undefined) { return undefined; }
  const clientSecret = await askForCredential(title => questions.secret(title), "Access client secret", token?.clientSecret);
  return clientSecret === undefined ? undefined : { serverUrl, clientId, clientSecret };
}

async function askForMailbox(questions: Questions, addresses: string[], saved: Mailbox | undefined): Promise<string | undefined> {
  if (addresses.length === 0) { throw new Error("The server has no mailboxes yet. Create a mailbox for this project on its web page, then run /mail setup again."); }
  const current = addresses.filter(address => address === saved?.address);
  return questions.select("Mailbox for this project", [...current, ...addresses.filter(address => address !== saved?.address)]);
}

export async function askForAccount(
  questions: Questions,
  saved: Partial<Account>,
  listMailboxes: (server: ServerAccess) => Promise<string[]>,
): Promise<Account | undefined> {
  const server = await askForServer(questions, saved.server);
  if (!server) { return undefined; }
  const address = await askForMailbox(questions, await listMailboxes(server), saved.mailbox);
  if (!address) { return undefined; }
  const rules = await askForRules(questions, saved.mailbox?.rules ?? DEFAULT_RULES);
  return rules && { server, mailbox: { address, rules } };
}
