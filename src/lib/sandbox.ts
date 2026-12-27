// Blocks all network access from generated HTML. The policy goes before any
// generated markup so that no script can run ahead of it.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'";

export function withCsp(html: string): string {
  const body = html.replace(/^\s*<!doctype[^>]*>/i, '');
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">${body}`;
}
