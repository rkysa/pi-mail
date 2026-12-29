import { plainText } from "./inbox-message.ts";

const FULLY_SHOWN = /<\/?(?:p|br|div|b|i|strong|em|ul|ol|li|h[1-6]|pre|code|blockquote|a)\s*\/?>|<a href="[^"<>]*">/gi;

/** Removes what could move the cursor or reorder text in the terminal. */
export const printable = (value: string): string => value.replace(/[^\P{C}\n\t]/gu, "");

/** What the user reads before approving an email: readable text, or the full HTML when text would hide a part of it. */
export function reviewText(bodyHtml: string): string {
  const hidesNothing = !/<[a-z!/?]/i.test(bodyHtml.replace(FULLY_SHOWN, ""));
  return printable(hidesNothing ? plainText(bodyHtml) : bodyHtml);
}
