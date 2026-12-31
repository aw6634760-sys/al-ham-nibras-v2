import React from 'react';
import {FileText, Eye, Printer, Trash2} from 'lucide-react';
import type {StudentResultFile} from '@/src/types/app';

interface CompactResultsTableProps {
  results: StudentResultFile[];
  onViewDetails: (result: StudentResultFile) => void;
  onPrintResult?: (result: StudentResultFile) => void;
  onDeleteResult?: (id: string) => void;
}

function formatScorePair(awarded?: number, max?: number): string {
  if (typeof max !== 'number' || max <= 0) return '—';
  return `${awarded ?? 0} / ${max}`;
}

export const CompactResultsTable: React.FC<CompactResultsTableProps> = ({
  results,
  onViewDetails,
  onPrintResult,
  onDeleteResult,
}) => {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <th className="py-2.5 px-4 whitespace-nowrap">Student / Roll No</th>
              <th className="py-2.5 px-3 whitespace-nowrap">Sheet Type &amp; Code</th>
              <th className="py-2.5 px-3 whitespace-nowrap text-right">MCQ</th>
              <th className="py-2.5 px-3 whitespace-nowrap text-right">Subjective</th>
              <th className="py-2.5 px-3 whitespace-nowrap text-right">Total Marks</th>
              <th className="py-2.5 px-4 whitespace-nowrap text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {results.map((r) => {
              const isESheet = r.sheetFormat === 'e-sheet';
              const sheetLabel = isESheet
                ? r.paperCode
                  ? `E-Sheet · ${r.paperCode}`
                  : 'E-Sheet'
                : r.sheetFormat === 'plain'
                ? 'Plain Sheet'
                : 'Plain Sheet';

              const hasMcq = typeof r.mcqMax === 'number' && r.mcqMax > 0;
              const hasSubj = typeof r.subjectiveMax === 'number' && r.subjectiveMax > 0;
              const mcqText = formatScorePair(r.mcqAwarded, r.mcqMax);
              const subjText = hasSubj
                ? formatScorePair(r.subjectiveAwarded, r.subjectiveMax)
                : !hasMcq
                ? `${r.totalAwarded} / ${r.totalMax}`
                : '—';

              const scoreTone =
                r.percentage >= 80
                  ? 'text-emerald-700'
                  : r.percentage >= 50
                  ? 'text-slate-900'
                  : 'text-red-700';

              return (
                <tr
                  key={r.id}
                  onClick={() => onViewDetails(r)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onViewDetails(r);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`View result file for ${r.studentName}`}
                  className="group cursor-pointer transition-colors hover:bg-emerald-50/50 focus:bg-emerald-50/60 focus:outline-none"
                >
                  {/* File Icon + Student Name / Roll No */}
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
                        <FileText className="h-3.5 w-3.5" />
                      </span>
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-sm font-semibold text-slate-900 group-hover:text-emerald-900 truncate max-w-[180px] sm:max-w-[240px]">
                          {r.studentName}
                        </span>
                        {r.rollNumber ? (
                          <span className="font-mono text-xs text-slate-500 shrink-0">
                            #{r.rollNumber}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  {/* Sheet Type & Paper Code */}
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
                        isESheet
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 font-mono'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      {sheetLabel}
                    </span>
                  </td>

                  {/* MCQ Score */}
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-medium tabular-nums text-slate-700 whitespace-nowrap">
                    {mcqText}
                  </td>

                  {/* Subjective Score */}
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-medium tabular-nums text-slate-700 whitespace-nowrap">
                    {subjText}
                  </td>

                  {/* Total Marks */}
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span className="font-mono text-xs font-bold tabular-nums text-slate-900">
                      {r.totalAwarded}/{r.totalMax}
                    </span>
                    <span className={`ml-1.5 font-mono text-[11px] font-semibold tabular-nums ${scoreTone}`}>
                      ({r.percentage}%)
                    </span>
                  </td>

                  {/* Actions: View File, Single PDF, Delete */}
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onViewDetails(r);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View File</span>
                      </button>

                      {onPrintResult && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPrintResult(r);
                          }}
                          title="Download / Print PDF"
                          aria-label={`Download PDF for ${r.studentName}`}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 transition-colors cursor-pointer"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {onDeleteResult && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteResult(r.id);
                          }}
                          title="Delete student result"
                          aria-label={`Delete result for ${r.studentName}`}
                          className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
