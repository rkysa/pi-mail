import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ChangedEvent, InboxMessage, PushRequest, PushResult, ReadyEvent } from "@ranalubis/pi-inbox/contract";
import { AccountStore, type Account } from "./account.ts";
import { completeAction, parseAction, runAction, USAGE } from "./command.ts";
import { accessHeaders } from "./credentials.ts";
import type { SendingRules } from "./rules.ts";
import { MCP_NAME, SendGuard } from "./send-guard.ts";
import { MailSession } from "./session.ts";

const STATUS_KEY = "mail";

function toolExposure({ replies, newEmails }: SendingRules): Record<string, "hidden"> {
  return {
    list_mailboxes: "hidden",
    delete_email: "hidden",
    ...(replies === "off" ? { send_reply: "hidden" } : {}),
    ...(newEmails === "off" ? { send_email: "hidden" } : {}),
  };
}

export default function mail(pi: ExtensionAPI): void {
  let ui: ExtensionContext["ui"] | undefined;

  function push(message: InboxMessage): PushResult {
    let result: PushResult = { status: "closed" };
    const request: PushRequest = { message, ack: answer => { result = answer; } };
    pi.events.emit("inbox:push", request);
    return result;
  }

  function offerTools(account: Account | undefined): void {
    if (!account) { pi.unregisterMcpServer(MCP_NAME); return; }
    const { server, mailbox } = account;
    pi.registerMcpServer(MCP_NAME, {
      url: `${server.serverUrl}/mcp`,
      headers: accessHeaders(server),
      description: `Email of this project's mailbox ${mailbox.address}, which is always the mailboxId. Read the mail skill before answering or sending email.`,
      toolExposure: toolExposure(mailbox.rules),
    });
  }

  const session = new MailSession({
    openStore: projectRoot => new AccountStore(getAgentDir(), projectRoot),
    host: {
      push,
      offerTools,
      setStatus: text => ui?.setStatus(STATUS_KEY, text),
      error: text => ui?.notify(text, "error"),
    },
  });
  const guard = new SendGuard(() => session.active);

  pi.events.on("inbox:ready", data => session.inboxReady((data as ReadyEvent).projectRoot));
  pi.events.on("inbox:closed", () => session.inboxClosed());
  pi.events.on("inbox:changed", data => { void session.changed(data as ChangedEvent); });

  pi.on("session_start", (_event, ctx) => {
    ui = ctx.ui;
    session.showStatus();
  });
  pi.on("session_shutdown", () => session.inboxClosed());

  pi.on("tool_call", async (event, ctx) => {
    const reason = await guard.refusal(event.toolName, event.input as Record<string, unknown>, {
      hasUI: ctx.hasUI,
      confirm: (title, message) => ctx.ui.confirm(title, message),
    });
    return reason === undefined ? undefined : { block: true, reason };
  });

  pi.registerCommand("mail", {
    description: "Connect this project's mailbox to the inbox and set who agents may write to",
    getArgumentCompletions: completeAction,
    handler: async (args, ctx) => {
      const action = parseAction(args);
      if (!action) { ctx.ui.notify(USAGE, "warning"); return; }
      await runAction(action, ctx, session);
    },
  });
}
