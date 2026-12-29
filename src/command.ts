import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import type { Account, AccountStore } from "./account.ts";
import { describeError, MailServer } from "./mail-server.ts";
import type { SendingRules } from "./rules.ts";
import { SecretPrompt } from "./secret-prompt.ts";
import { NO_INBOX, statusLine, type MailSession } from "./session.ts";
import { askForAccount, askForRules, type Questions } from "./setup.ts";

export type MailAction = "status" | "setup" | "rules" | "connect" | "disconnect" | "forget";

const DESCRIPTIONS = new Map<MailAction, string>([
  ["status", "Show the mailbox and the sending rules"],
  ["setup", "Set the server, the access token, this project's mailbox and the sending rules"],
  ["rules", "Change who agents may write to"],
  ["connect", "Connect again and check for new email"],
  ["disconnect", "Stop receiving email in this session"],
  ["forget", "Remove this project's mailbox settings"],
]);

const NOT_SET_UP = "No mailbox is set up for this project. Use /mail setup.";
const UNCHANGED = "Nothing was changed.";

export const USAGE = `Use /mail ${[...DESCRIPTIONS.keys()].join(" | ")}`;

export function parseAction(args: string): MailAction | undefined {
  const word = args.trim().toLowerCase() || "status";
  return [...DESCRIPTIONS.keys()].find(action => action === word);
}

export function completeAction(prefix: string): AutocompleteItem[] | null {
  const typed = prefix.trim().toLowerCase();
  const items = [...DESCRIPTIONS].filter(([action]) => action.startsWith(typed)).map(([value, description]) => ({ value, label: value, description }));
  return items.length > 0 ? items : null;
}

const questionsIn = ({ ui }: ExtensionCommandContext): Questions => ({
  input: (title, placeholder) => ui.input(title, placeholder),
  select: (title, options) => ui.select(title, options),
  secret: title => ui.custom<string | undefined>((tui, theme, _keybindings, done) => new SecretPrompt({ title, theme, done, requestRender: () => tui.requestRender() })),
});

interface Project {
  root: string;
  store: AccountStore;
}

function projectOf({ projectRoot, store }: MailSession): Project {
  if (projectRoot === undefined || !store) { throw new Error(NO_INBOX); }
  return { root: projectRoot, store };
}

/** Setup must stay possible when a saved file is damaged. */
function savedAccount(store: AccountStore): Partial<Account> {
  const attempt = <T>(load: () => T | undefined): T | undefined => {
    try { return load(); } catch { return undefined; }
  };
  return { ...attempt(() => store.load()), server: attempt(() => store.server()) } as Partial<Account>;
}

function describeRules({ replies, newEmails, approved }: SendingRules): string {
  const replyText = { send: "sent without asking, only to the original sender", ask: "you approve each one", off: "drafts only" }[replies];
  const exceptions = approved.length > 0 ? `, except to ${approved.join(", ")}` : "";
  const newText = { ask: `you approve each one${exceptions}`, off: "drafts only" }[newEmails];
  return `Replies: ${replyText}\nNew emails: ${newText}`;
}

async function setup(ctx: ExtensionCommandContext, session: MailSession): Promise<string> {
  const { root, store } = projectOf(session);
  const account = await askForAccount(questionsIn(ctx), savedAccount(store), server => new MailServer(server).mailboxes());
  if (!account) { return UNCHANGED; }
  session.use(account, root);
  return `New email to ${account.mailbox.address} now arrives in the inbox.\n${describeRules(account.mailbox.rules)}\nThe access token is saved in ${store.serverPath}, readable only by you, and shared by your projects.`;
}

async function changeRules(ctx: ExtensionCommandContext, session: MailSession): Promise<string> {
  const { root, store } = projectOf(session);
  const account = store.load();
  if (!account) { return NOT_SET_UP; }
  const rules = await askForRules(questionsIn(ctx), account.mailbox.rules);
  if (!rules) { return UNCHANGED; }
  session.use({ ...account, mailbox: { ...account.mailbox, rules } }, root);
  return describeRules(rules);
}

function describeStatus(session: MailSession): string {
  const { store } = projectOf(session);
  const account = store.load();
  if (!account) { return NOT_SET_UP; }
  const state = session.active ? statusLine(session.active.watcher.status()) : "Not connected. Use /mail connect.";
  return `${account.mailbox.address} on ${account.server.serverUrl}\n${describeRules(account.mailbox.rules)}\n${state}`;
}

async function forget(ctx: ExtensionCommandContext, session: MailSession): Promise<string> {
  const { store } = projectOf(session);
  const tokenToo = await ctx.ui.select("Forget the email settings", ["Only this project's mailbox", "Also the access token, which your other projects use"]);
  if (tokenToo === undefined) { return UNCHANGED; }
  store.forgetMailbox();
  const removeToken = tokenToo.startsWith("Also");
  if (removeToken) { store.forgetServer(); }
  session.disconnect();
  return removeToken ? "The mailbox settings and the access token were deleted from this computer." : "This project's mailbox settings were deleted. The access token is still saved.";
}

function perform(action: MailAction, ctx: ExtensionCommandContext, session: MailSession): string | Promise<string> {
  switch (action) {
    case "status": return describeStatus(session);
    case "setup": return setup(ctx, session);
    case "rules": return changeRules(ctx, session);
    case "connect":
      projectOf(session);
      return session.connect() ? "Checking for new email." : NOT_SET_UP;
    case "disconnect": return session.disconnect() ? "Disconnected. New email waits on the server until you connect again." : "No mailbox was connected.";
    case "forget": return forget(ctx, session);
  }
}

export async function runAction(action: MailAction, ctx: ExtensionCommandContext, session: MailSession): Promise<void> {
  try {
    ctx.ui.notify(await perform(action, ctx, session), "info");
  } catch (error) {
    ctx.ui.notify(describeError(error), "error");
  }
}
