import React, {useEffect} from 'react';
import {X} from 'lucide-react';
import type {StudentResultFile} from '@/src/types/app';
import {StudentResultCard} from '@/src/components/StudentResultCard';

interface ResultDetailModalProps {
  result: StudentResultFile | null;
  onClose: () => void;
  onPrint: (result: StudentResultFile) => void;
  onDelete?: (id: string) => void;
}

export const ResultDetailModal: React.FC<ResultDetailModalProps> = ({
  result,
  onClose,
  onPrint,
  onDelete,
}) => {
  useEffect(() => {
    if (!result) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [result, onClose]);

  if (!result) return null;

  const handleDelete = (id: string) => {
    if (!onDelete) return;
    onDelete(id);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-5 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${result.studentName} result file details`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200">
        {/* Modal Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900">
              Result File — {result.studentName}
              {result.rollNumber ? (
                <span className="ml-1.5 font-mono text-xs font-medium text-slate-500">
                  #{result.rollNumber}
                </span>
              ) : null}
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              {result.subject} · Complete question-by-question breakdown &amp; deduction notes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Close result details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Complete Breakdown */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 bg-slate-50/70">
          <StudentResultCard
            result={result}
            onPrint={onPrint}
            onDelete={onDelete ? handleDelete : undefined}
          />
        </div>
      </div>
    </div>
  );
};
