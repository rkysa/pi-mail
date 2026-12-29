import { exec } from "node:child_process";
import { promisify } from "node:util";
import { isPlainCredential, type ServerAccess } from "./account.ts";

const COMMAND_TIMEOUT_MS = 30_000;
const run = promisify(exec);

async function valueOf(credential: string): Promise<string> {
  if (!credential.startsWith("!")) { return credential; }
  const output = await run(credential.slice(1), { timeout: COMMAND_TIMEOUT_MS }).then(({ stdout }) => stdout.trim(), () => "");
  if (!isPlainCredential(output)) { throw new Error("The command for the access token failed or did not print a token."); }
  return output;
}

export type AccessHeaders = Record<"CF-Access-Client-Id" | "CF-Access-Client-Secret", string>;

/** The headers as pi's MCP client accepts them: it runs `!command` values itself. */
export const accessHeaders = ({ clientId, clientSecret }: ServerAccess): AccessHeaders =>
  ({ "CF-Access-Client-Id": clientId, "CF-Access-Client-Secret": clientSecret });

export async function resolvedAccessHeaders(access: ServerAccess): Promise<AccessHeaders> {
  const [clientId, clientSecret] = await Promise.all([valueOf(access.clientId), valueOf(access.clientSecret)]);
  return accessHeaders({ ...access, clientId, clientSecret });
}
