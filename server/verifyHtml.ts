import vm from 'node:vm';
import type { RepoAnalysis, SimulationVerification } from '../shared/types.ts';

const SANDBOX_FORBIDDEN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Accesses window.parent or window.top', regex: /\b(?:window\s*\.\s*(?:parent|top)|parent\.document|top\.document)\b/i },
  { label: 'Uses browser storage (localStorage/sessionStorage/indexedDB/cookie)', regex: /\b(?:localStorage|sessionStorage|indexedDB|document\.cookie)\b/i },
  { label: 'Uses blocking dialog (alert/confirm/prompt)', regex: /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/i },
  { label: 'Attempts network call (fetch/XMLHttpRequest/WebSocket)', regex: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\s*\(/i },
  { label: 'Loads external script or stylesheet', regex: /<(?:script[^>]+src|link[^>]+href)\s*=\s*["']https?:\/\//i },
  { label: 'Embeds custom CSP meta tag inside simulation', regex: /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy/i },
];

function extractInlineScripts(html: string): string[] {
  const scripts: string[] = [];
  const regex = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(regex)) {
    const typeMatch = match[0].match(/type\s*=\s*["']([^"']+)["']/i);
    const type = typeMatch?.[1]?.toLowerCase() || '';
    if (type && !type.includes('javascript') && type !== 'module') continue;
    const code = match[1]?.trim();
    if (code) scripts.push(code);
  }
  return scripts;
}

function checkScriptSyntax(scripts: string[]): string[] {
  const errors: string[] = [];
  for (let i = 0; i < scripts.length; i++) {
    try {
      // Syntax-check only — never executes the script.
      new vm.Script(scripts[i], { filename: `simulation-script-${i + 1}.js` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Script #${i + 1} syntax error: ${msg}`);
    }
  }
  return errors;
}

function tokenizeWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'with', 'button', 'input', 'tab', 'toggle', 'view', 'open', 'click'].includes(w));
}

function checkControlCoverage(html: string, analysis?: RepoAnalysis): { matched: number; total: number; missing: string[] } {
  const controls = analysis?.controls ?? [];
  if (controls.length === 0) return { matched: 0, total: 0, missing: [] };

  const visibleLower = html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .toLowerCase();

  let matched = 0;
  const missing: string[] = [];

  for (const ctrl of controls) {
    const labelLower = ctrl.label.trim().toLowerCase();
    if (!labelLower) continue;
    if (visibleLower.includes(labelLower)) {
      matched += 1;
      continue;
    }
    const tokens = tokenizeWords(labelLower);
    if (tokens.length > 0 && tokens.some((t) => visibleLower.includes(t))) {
      matched += 1;
    } else {
      missing.push(ctrl.label);
    }
  }

  return { matched, total: controls.length, missing };
}

export function verifySimulationHtml(html: string, analysis?: RepoAnalysis): SimulationVerification {
  const issues: string[] = [];
  const sandboxViolations: string[] = [];
  const scripts = extractInlineScripts(html);
  const syntaxErrors = checkScriptSyntax(scripts);

  for (const err of syntaxErrors) {
    issues.push(err);
  }

  for (const rule of SANDBOX_FORBIDDEN_PATTERNS) {
    // Only scan script/html appropriately (for network/storage rules, check inside scripts to avoid false positives on docs text)
    const target = rule.label.startsWith('Loads external') || rule.label.startsWith('Embeds custom')
      ? html
      : scripts.join('\n');
    if (target && rule.regex.test(target)) {
      sandboxViolations.push(rule.label);
      issues.push(rule.label);
    }
  }

  const coverage = checkControlCoverage(html, analysis);
  const controlCoverage = coverage.total > 0 ? Math.round((coverage.matched / coverage.total) * 100) / 100 : 1;

  if (coverage.total >= 3 && controlCoverage < 0.45) {
    const sample = coverage.missing.slice(0, 5).join(', ');
    issues.push(`Low control coverage (${coverage.matched}/${coverage.total}). Missing controls: ${sample}`);
  }

  const hasInteractiveElement = /<(?:button|input|select|textarea|canvas|form)\b/i.test(html);
  if (!hasInteractiveElement) {
    issues.push('Simulation HTML contains no interactive controls (buttons, inputs, forms, or canvas).');
  }

  return {
    ok: syntaxErrors.length === 0 && sandboxViolations.length === 0 && hasInteractiveElement,
    issues,
    matchedControls: coverage.matched,
    totalControls: coverage.total,
    controlCoverage,
    syntaxErrors,
    sandboxViolations,
  };
}
