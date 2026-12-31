import React, {useMemo, useState} from 'react';
import {FileCheck2, Search, RotateCcw, Printer, Trash2, AlertTriangle} from 'lucide-react';
import {SUBJECTS, type StudentResultFile} from '@/src/types/app';
import {CompactResultsTable} from '@/src/components/CompactResultsTable';
import {ResultDetailModal} from '@/src/components/ResultDetailModal';
import {OfflineBanner} from '@/src/components/OfflineBanner';

interface ResultDashboardTabProps {
  results: StudentResultFile[];
  isOnline: boolean;
  onPrintResult: (result: StudentResultFile) => void;
  onPrintBatch: (results: StudentResultFile[], title: string) => void;
  onDeleteResult: (id: string) => void;
  onClearAllResults: () => void;
  onGoToChecking: () => void;
}

export const ResultDashboardTab: React.FC<ResultDashboardTabProps> = ({
  results,
  isOnline,
  onPrintResult,
  onPrintBatch,
  onDeleteResult,
  onClearAllResults,
  onGoToChecking,
}) => {
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<string>('ALL');
  const [selectedResult, setSelectedResult] = useState<StudentResultFile | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return results.filter((r) => {
      if (subjectFilter !== 'ALL' && r.subject !== subjectFilter) return false;
      if (modeFilter !== 'ALL' && r.checkingMode !== modeFilter) return false;
      if (!q) return true;
      return (
        r.studentName.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.schoolName.toLowerCase().includes(q) ||
        (r.paperCode || '').toLowerCase().includes(q)
      );
    });
  }, [results, query, subjectFilter, modeFilter]);

  const stats = useMemo(() => {
    const total = results.length;
    const avgPct =
      total > 0
        ? Math.round((results.reduce((s, r) => s + r.percentage, 0) / total) * 10) / 10
        : 0;
    const uniqueSubjects = new Set(results.map((r) => r.subject)).size;
    return {total, avgPct, uniqueSubjects};
  }, [results]);

  const batchTitle =
    subjectFilter !== 'ALL'
      ? `${subjectFilter} — Complete Result Sheet`
      : 'Complete Batch Result Sheet';

  return (
    <div className="space-y-5">
      {!isOnline && <OfflineBanner compact />}

      {/* Compact Metrics Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Checked Results</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {stats.total}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Average Score</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
            {stats.avgPct}%
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3.5">
          <div className="text-[11px] font-medium text-slate-500">Subjects</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {stats.uniqueSubjects}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-6 relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search student name, roll number, or subject..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Subjects</option>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex gap-2">
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Modes</option>
              <option value="strict">Strict</option>
              <option value="fair">Fair Notes</option>
            </select>
            {(query || subjectFilter !== 'ALL' || modeFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSubjectFilter('ALL');
                  setModeFilter('ALL');
                }}
                className="rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50 cursor-pointer"
                title="Reset filters"
                aria-label="Reset filters"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Results Toolbar */}
      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-sm font-semibold text-slate-800 tabular-nums">
            {filtered.length} Result File{filtered.length > 1 ? 's' : ''}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onPrintBatch(filtered, batchTitle)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Download Complete Result PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear All</span>
            </button>
          </div>
        </div>
      )}

      {/* Results List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-14 px-4 text-center">
          <FileCheck2 className="h-10 w-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800">
            {results.length === 0 ? 'No saved results yet' : 'No matching results found'}
          </h3>
          <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
            {results.length === 0
              ? 'Check student answer sheets to generate individual printable result files. Everything is stored privately on this device for offline access.'
              : 'Try adjusting your search or subject filter.'}
          </p>
          {results.length === 0 && (
            <button
              type="button"
              onClick={onGoToChecking}
              className="mt-5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              Go to Paper Sheets &amp; Checking
            </button>
          )}
        </div>
      ) : (
        <CompactResultsTable
          results={filtered}
          onViewDetails={(res) => setSelectedResult(res)}
          onPrintResult={onPrintResult}
          onDeleteResult={onDeleteResult}
        />
      )}

      <ResultDetailModal
        result={selectedResult}
        onClose={() => setSelectedResult(null)}
        onPrint={onPrintResult}
        onDelete={onDeleteResult}
      />

      {/* In-app Clear All confirmation dialog */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-all-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 border border-red-100">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div>
                <h4 id="clear-all-title" className="text-sm font-bold text-slate-900">
                  Clear All Checked Results
                </h4>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Are you sure you want to delete all checked results?
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowClearConfirm(false);
                  setSelectedResult(null);
                  onClearAllResults();
                }}
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Yes, Delete All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
