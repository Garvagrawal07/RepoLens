import type { RepoAnalysis, RepoSnapshot } from '../../shared/types.ts';

function sanitizeMermaidId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
  return cleaned && /^[a-zA-Z]/.test(cleaned) ? cleaned : fallback;
}

function escapeMermaidLabel(raw: string): string {
  return raw.replace(/"/g, "'").replace(/[\r\n]+/g, ' ').slice(0, 60);
}

export function buildAnalysisMarkdown(snapshot: RepoSnapshot, analysis: RepoAnalysis): string {
  const lines: string[] = [];
  lines.push(`# ${analysis.appName} — RepoLens Analysis`);
  lines.push('');
  lines.push(`> ${analysis.tagline}`);
  lines.push('');
  lines.push(`- **Repository:** [${snapshot.metadata.fullName}](${snapshot.metadata.htmlUrl})`);
  lines.push(`- **Type:** ${analysis.appType}`);
  lines.push(`- **Primary language:** ${snapshot.metadata.language}`);
  lines.push(`- **Stars:** ${snapshot.metadata.stars} · **Forks:** ${snapshot.metadata.forks}`);
  lines.push(`- **Branch:** \`${snapshot.metadata.defaultBranch}\`${snapshot.commitSha ? ` (\`${snapshot.commitSha.slice(0, 8)}\`)` : ''}`);
  if (typeof analysis.verifiedFileRefs === 'number' && typeof analysis.totalFileRefs === 'number') {
    lines.push(`- **Verified file references:** ${analysis.verifiedFileRefs}/${analysis.totalFileRefs}`);
  }
  lines.push('');
  lines.push('## Summary');
  lines.push(analysis.summary || snapshot.metadata.description);
  lines.push('');

  if (analysis.techStack.length > 0) {
    lines.push('## Tech Stack');
    lines.push(analysis.techStack.map((t) => `- ${t}`).join('\n'));
    lines.push('');
  }

  // Mermaid architecture diagram
  if (analysis.architectureNodes.length > 0) {
    lines.push('## Architecture Diagram');
    lines.push('```mermaid');
    lines.push('flowchart LR');
    const layers = new Map<string, typeof analysis.architectureNodes>();
    for (const node of analysis.architectureNodes) {
      const list = layers.get(node.layer) ?? [];
      list.push(node);
      layers.set(node.layer, list);
    }
    let idx = 0;
    const layerIds: string[] = [];
    for (const [layer, nodes] of layers) {
      const sgId = sanitizeMermaidId(`layer_${layer}`, `layer_${idx}`);
      lines.push(`  subgraph ${sgId}["${layer.toUpperCase()}"]`);
      for (const n of nodes) {
        idx += 1;
        const nId = sanitizeMermaidId(n.id, `node_${idx}`);
        lines.push(`    ${nId}["${escapeMermaidLabel(n.name)}"]`);
      }
      lines.push('  end');
      layerIds.push(sgId);
    }
    for (let i = 0; i < layerIds.length - 1; i++) {
      lines.push(`  ${layerIds[i]} --> ${layerIds[i + 1]}`);
    }
    lines.push('```');
    lines.push('');
  }

  if (analysis.architectureNodes.length > 0) {
    lines.push('## Architecture Modules');
    lines.push('| Layer | Module | Responsibility | File |');
    lines.push('|---|---|---|---|');
    for (const n of analysis.architectureNodes) {
      lines.push(`| ${n.layer} | ${n.name} | ${n.role} | \`${n.fileRef}\`${n.fileExists === false ? ' *(missing)*' : ''} |`);
    }
    lines.push('');
  }

  if (analysis.screens.length > 0) {
    lines.push('## Screens & Views');
    lines.push('| Screen | Purpose | Origin | File |');
    lines.push('|---|---|---|---|');
    for (const s of analysis.screens) {
      lines.push(`| ${s.name} | ${s.purpose} | ${s.origin} | \`${s.fileRef || '—'}\` |`);
    }
    lines.push('');
  }

  if (analysis.controls.length > 0) {
    lines.push('## Interactive Controls');
    lines.push('| Control | Kind | Action | Origin | File |');
    lines.push('|---|---|---|---|---|');
    for (const c of analysis.controls) {
      lines.push(`| ${c.label} | ${c.kind} | ${c.action} | ${c.origin} | \`${c.fileRef || '—'}\` |`);
    }
    lines.push('');
  }

  if (analysis.routes.length > 0) {
    lines.push('## Routes / Commands / Endpoints');
    lines.push('| Method | Path | Purpose | Origin | File |');
    lines.push('|---|---|---|---|---|');
    for (const r of analysis.routes) {
      lines.push(`| ${r.method || '—'} | \`${r.path}\` | ${r.purpose} | ${r.origin} | \`${r.fileRef || '—'}\` |`);
    }
    lines.push('');
  }

  if (analysis.omittedCapabilities.length > 0) {
    lines.push('## Omitted in Client-Only Preview');
    for (const item of analysis.omittedCapabilities) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  if (analysis.keyInsights.length > 0) {
    lines.push('## Key Insights');
    for (const item of analysis.keyInsights) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function downloadAnalysisMarkdown(snapshot: RepoSnapshot, analysis: RepoAnalysis): void {
  const md = buildAnalysisMarkdown(snapshot, analysis);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${snapshot.metadata.name.toLowerCase().replace(/[^a-z0-9-_]/g, '-')}-analysis.md`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
