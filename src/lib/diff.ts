export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  text: string;
}

// Compact line-by-line diff capped to avoid slowdowns on huge HTML documents.
export function computeLineDiff(beforeText: string, afterText: string, maxLines = 600): DiffLine[] {
  const a = beforeText.split('\n').slice(0, maxLines);
  const b = afterText.split('\n').slice(0, maxLines);
  const m = a.length;
  const n = b.length;

  // Trim matching prefix & suffix first for speed
  let start = 0;
  while (start < m && start < n && a[start] === b[start]) start++;

  let endA = m;
  let endB = n;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < start; i++) out.push({ kind: 'same', text: a[i] });

  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  // Use simple LCS DP if middle section is reasonably sized
  if (midA.length * midB.length <= 25_000) {
    const dp: number[][] = Array.from({ length: midA.length + 1 }, () =>
      new Array<number>(midB.length + 1).fill(0)
    );
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) dp[i][j] = 1 + dp[i + 1][j + 1];
        else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        out.push({ kind: 'same', text: midA[i] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ kind: 'remove', text: midA[i] });
        i++;
      } else {
        out.push({ kind: 'add', text: midB[j] });
        j++;
      }
    }
    while (i < midA.length) out.push({ kind: 'remove', text: midA[i++] });
    while (j < midB.length) out.push({ kind: 'add', text: midB[j++] });
  } else {
    for (const line of midA) out.push({ kind: 'remove', text: line });
    for (const line of midB) out.push({ kind: 'add', text: line });
  }

  for (let i = endA; i < m; i++) out.push({ kind: 'same', text: a[i] });
  return out;
}
