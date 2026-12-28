import { useMemo } from 'react';
import { computeLineDiff } from '../lib/diff.ts';

interface DiffViewProps {
  beforeLabel: string;
  afterLabel: string;
  beforeText: string;
  afterText: string;
}

export function DiffView({ beforeLabel, afterLabel, beforeText, afterText }: DiffViewProps) {
  const lines = useMemo(() => computeLineDiff(beforeText, afterText), [beforeText, afterText]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'remove').length;

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-200">
      <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between gap-3 text-[12px] text-slate-400">
        <span className="font-mono truncate">
          {beforeLabel} → {afterLabel}
        </span>
        <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
          <span className="text-emerald-400">+{added}</span>
          <span className="text-rose-400">-{removed}</span>
        </div>
      </div>
      <div className="flex-1 overflow-auto font-mono text-[12px] leading-[1.6]">
        {added === 0 && removed === 0 ? (
          <p className="p-6 text-slate-400">No line differences between these versions.</p>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr
                  key={i}
                  className={
                    line.kind === 'add'
                      ? 'bg-emerald-950/60 text-emerald-200'
                      : line.kind === 'remove'
                        ? 'bg-rose-950/60 text-rose-200'
                        : 'text-slate-400'
                  }
                >
                  <td className="select-none w-7 pl-3 pr-2 text-center opacity-70 align-top">
                    {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                  </td>
                  <td className="pr-4 whitespace-pre">{line.text || ' '}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
