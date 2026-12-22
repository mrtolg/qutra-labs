/* Text bound for an XML part. Tool output carries characters XML 1.0 does
   not allow at all, not even escaped (NUL, the escape that starts a colour
   code, a bell), and one of them is enough for Word to call the file
   corrupt. They become U+FFFD, so the reader sees that something was there. */

/** Anything outside XML 1.0's Char production: C0 controls other than tab,
    LF and CR, lone surrogates, U+FFFE and U+FFFF. */
const NOT_XML = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

export function xmlSafe(text: string): string {
  return text.replace(NOT_XML, "\uFFFD");
}

/** Text for an element or an attribute value. */
export function escapeXml(text: string): string {
  return xmlSafe(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
