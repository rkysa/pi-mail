export const MCP_NAME = "email";
const TOOL_PREFIX = `mcp__${MCP_NAME}__`;

/** The access token opens every mailbox on the server. Returns why a call must not leave the project's own, or undefined when it does not. */
export function outsideMailbox(toolName: string, input: Record<string, unknown>, address: string): string | undefined {
  if (!toolName.startsWith(TOOL_PREFIX) || input.mailboxId === address) { return undefined; }
  return `This project may only use the mailbox ${address}. Pass it as mailboxId.`;
}
