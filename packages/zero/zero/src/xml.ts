/** Every character that XML 1.0 does not have. */
const NOT_XML = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu

/** `markup` with the characters that XML has; the others have no meaning in a feed, a sitemap or a picture. */
export const xmlCharacters = (markup: string): string => markup.replace(NOT_XML, '')

/** Any text as the text or the attribute value of an XML element (feeds, sitemaps, SVG). */
export const escapeXml = (text: string): string =>
  xmlCharacters(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
