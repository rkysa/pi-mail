const ADDRESS = /^[^\s@,;:<>()"\\]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i;

export const isAddress = (value: unknown): value is string => typeof value === "string" && ADDRESS.test(value);

export const domainOf = (address: string): string => address.slice(address.lastIndexOf("@") + 1).toLowerCase();

/** The address in `Name <address>` or a bare address, or undefined when the header names none or several. */
export function singleAddress(header: string): string | undefined {
  const text = header.trim();
  const bracketed = [...text.matchAll(/<([^<>]*)>/g)].map(match => match[1]!.trim());
  const address = bracketed.length === 0 ? text : bracketed[0];
  return bracketed.length <= 1 && isAddress(address) ? address.toLowerCase() : undefined;
}
