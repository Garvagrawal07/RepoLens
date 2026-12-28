const INCOMPLETE = 'Generated simulation HTML was incomplete. Please try again.';

export interface HtmlPatch {
  find: string;
  replace: string;
}

// Keeps only the HTML document, dropping code fences or commentary around it.
// Backticks inside the document are left alone.
export function extractHtmlDocument(raw: string): string {
  let start = raw.search(/<!doctype\s+html/i);
  if (start < 0) start = raw.search(/<html[\s>]/i);

  const last = [...raw.matchAll(/<\/html\s*>/gi)].at(-1);
  if (start < 0 || !last || last.index === undefined || last.index < start) {
    throw new Error(INCOMPLETE);
  }
  return raw.slice(start, last.index + last[0].length);
}

// Applies targeted search/replace patches sequentially when each `find` snippet
// matches exactly once, keeping working parts of the simulation untouched.
export function applyHtmlPatches(
  currentHtml: string,
  patches: HtmlPatch[]
): { ok: boolean; html: string; appliedCount: number; failedReason?: string } {
  if (!Array.isArray(patches) || patches.length === 0) {
    return { ok: false, html: currentHtml, appliedCount: 0, failedReason: 'No patches provided.' };
  }

  let working = currentHtml;
  let applied = 0;

  for (let i = 0; i < patches.length; i++) {
    const patch = patches[i];
    if (!patch || typeof patch.find !== 'string' || typeof patch.replace !== 'string' || !patch.find) {
      return {
        ok: false,
        html: currentHtml,
        appliedCount: applied,
        failedReason: `Patch ${i + 1} had empty or invalid find/replace text.`,
      };
    }

    const firstIdx = working.indexOf(patch.find);
    if (firstIdx < 0) {
      return {
        ok: false,
        html: currentHtml,
        appliedCount: applied,
        failedReason: `Patch ${i + 1} target was not found in current HTML.`,
      };
    }

    const secondIdx = working.indexOf(patch.find, firstIdx + patch.find.length);
    if (secondIdx >= 0) {
      return {
        ok: false,
        html: currentHtml,
        appliedCount: applied,
        failedReason: `Patch ${i + 1} matched multiple locations.`,
      };
    }

    working =
      working.slice(0, firstIdx) +
      patch.replace +
      working.slice(firstIdx + patch.find.length);
    applied += 1;
  }

  try {
    return {
      ok: true,
      html: extractHtmlDocument(working),
      appliedCount: applied,
    };
  } catch {
    return {
      ok: false,
      html: currentHtml,
      appliedCount: applied,
      failedReason: 'Patched HTML was no longer a complete document.',
    };
  }
}

export function extractSimulationMeta(html: string, fallbackName: string): { summary: string; hints: string[] } {
  const summaryMatch = html.match(/<meta\s+name=["']repolens-summary["']\s+content=["']([^"']+)["']/i);
  const hintsMatch = html.match(/<meta\s+name=["']repolens-hints["']\s+content=["']([^"']+)["']/i);

  const summary = summaryMatch?.[1]?.trim() || `Interactive preview of ${fallbackName}`;
  const hints = hintsMatch?.[1]
    ? hintsMatch[1]
        .split('|')
        .map((h) => h.trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];

  return { summary, hints };
}
