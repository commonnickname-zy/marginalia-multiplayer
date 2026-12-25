/**
 * Adds a `<style>` element at the end of a serialized chapter's `<head>`. The CSS must be our own
 * (never book content). Returns the HTML unchanged when it has no `</head>` to put it before.
 */
export function injectHeadStyle(html: string, id: string, css: string): string {
  const close = /<\/head\s*>/i.exec(html);
  if (!close) return html;
  return `${html.slice(0, close.index)}<style id="${id}">${css}</style>${html.slice(close.index)}`;
}
