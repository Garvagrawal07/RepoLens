const SANDBOX_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}">`;

// Lightweight error reporter injected ONLY inside the embedded PreviewPane iframe
// (never in downloaded HTML). Posts uncaught runtime errors up to the host frame.
const RUNTIME_BRIDGE_SCRIPT = `<script>(function(){
if(window.__repolensBridge)return;window.__repolensBridge=true;
function send(msg,line){try{parent.postMessage({type:'repolens-runtime-error',message:String(msg||'Runtime error').slice(0,280),line:typeof line==='number'?line:undefined},'*');}catch(_){}}
window.addEventListener('error',function(e){send(e.message||(e.error&&e.error.message)||'Script error',e.lineno);});
window.addEventListener('unhandledrejection',function(e){var r=e.reason;send(r&&r.message?r.message:String(r||'Unhandled promise rejection'));});
})();</script>`;

// Removes any existing Content-Security-Policy meta tag so untrusted generated HTML
// cannot ship a permissive policy ahead of ours.
function stripExistingCspMeta(html: string): string {
  return html.replace(
    /<meta\b[^>]*\bhttp-equiv\s*=\s*(?:"\s*content-security-policy\s*"|'\s*content-security-policy\s*'|content-security-policy\b)[^>]*>/gi,
    ''
  );
}

function injectAtHeadStart(html: string, snippet: string): string {
  const headOpen = html.match(/<head(?:\s[^>]*)?>/i);
  if (headOpen && headOpen.index !== undefined) {
    const insertAt = headOpen.index + headOpen[0].length;
    return `${html.slice(0, insertAt)}\n${snippet}${html.slice(insertAt)}`;
  }

  const htmlOpen = html.match(/<html(?:\s[^>]*)?>/i);
  if (htmlOpen && htmlOpen.index !== undefined) {
    const insertAt = htmlOpen.index + htmlOpen[0].length;
    return `${html.slice(0, insertAt)}\n<head>${snippet}</head>${html.slice(insertAt)}`;
  }

  return `${snippet}\n${html}`;
}

// Always strips any existing CSP meta tag and injects our strict policy FIRST
// so previews and downloaded HTML files cannot bypass sandbox restrictions.
export function withCsp(html: string): string {
  if (!html) return html;
  const cleaned = stripExistingCspMeta(html);
  return injectAtHeadStart(cleaned, CSP_META);
}

// Wraps HTML with our strict CSP first, then the tiny postMessage error bridge
// for live in-app diagnostics inside PreviewPane.
export function withPreviewSandbox(html: string): string {
  if (!html) return html;
  const cleaned = stripExistingCspMeta(html);
  return injectAtHeadStart(cleaned, `${CSP_META}\n${RUNTIME_BRIDGE_SCRIPT}`);
}
