const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`;

// Injects a strict Content-Security-Policy meta tag into generated simulation HTML
// so previews and downloaded HTML files cannot make external network requests.
export function withCsp(html: string): string {
  if (!html) return html;
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
    return html;
  }

  const headOpen = html.match(/<head(?:\s[^>]*)?>/i);
  if (headOpen && headOpen.index !== undefined) {
    const insertAt = headOpen.index + headOpen[0].length;
    return `${html.slice(0, insertAt)}\n${CSP_META}${html.slice(insertAt)}`;
  }

  const htmlOpen = html.match(/<html(?:\s[^>]*)?>/i);
  if (htmlOpen && htmlOpen.index !== undefined) {
    const insertAt = htmlOpen.index + htmlOpen[0].length;
    return `${html.slice(0, insertAt)}\n<head>${CSP_META}</head>${html.slice(insertAt)}`;
  }

  return `${CSP_META}\n${html}`;
}
