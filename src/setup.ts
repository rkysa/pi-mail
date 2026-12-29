import { credential, serverOrigin, type Account, type Mailbox, type ServerAccess } from "./account.ts";

/** Every question resolves to undefined when the user cancels it. */
export interface Questions {
  input(title: string, placeholder: string): Promise<string | undefined>;
  secret(title: string): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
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
  return address ? { server, mailbox: { address } } : undefined;
}
