const INCOMPLETE = 'Generated simulation HTML was incomplete. Please try again.';

// Keeps only the HTML document, dropping code fences or commentary around it.
// Backticks inside the document are left alone.
export function extractHtmlDocument(raw: string): string {
  let start = raw.search(/<!doctype\s+html/i);
  if (start < 0) start = raw.search(/<html[\s>]/i);

  const last = [...raw.matchAll(/<\/html\s*>/gi)].at(-1);
  if (start < 0 || !last || last.index < start) {
    throw new Error(INCOMPLETE);
  }
  return raw.slice(start, last.index + last[0].length);
}
