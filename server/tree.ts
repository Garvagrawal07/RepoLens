import type { RepoTreeNode } from '../shared/types.ts';

// Trims a large tree by dropping the deepest paths first, so that every
// top-level folder stays visible. Listing order is preserved.
export function limitTree(tree: RepoTreeNode[], max: number): RepoTreeNode[] {
  if (tree.length <= max) return tree;
  const depth = (n: RepoTreeNode) => n.path.split('/').length;
  const kept = new Set([...tree].sort((a, b) => depth(a) - depth(b)).slice(0, max));
  return tree.filter((n) => kept.has(n));
}
