import React, {useState} from 'react';
import {Check, Copy, Printer, Share2, Trash2} from 'lucide-react';
import {BrandLogo} from '@/src/components/BrandLogo';
import type {StudentResultFile} from '@/src/types/app';

interface StudentResultCardProps {
  result: StudentResultFile;
  onPrint: (result: StudentResultFile) => void;
  onDelete?: (id: string) => void;
  isPrintPreview?: boolean;
}

export function formatResultPlainText(result: StudentResultFile): string {
  const sheetsText = result.sheetNumbers.length
    ? `Sheets: ${result.sheetNumbers.join(', ')}`
    : '';
  const modeText = result.checkingMode === 'strict' ? 'Strict Checking' : 'Normal / Fair Notes Checking';
  const formatText =
    result.sheetFormat === 'e-sheet'
      ? `Board E-Sheet${result.paperCode ? ` (Paper Code: ${result.paperCode})` : ''}`
      : result.sheetFormat === 'plain'
      ? 'Plain Paper / Sadi Sheet'
      : '';
  const hasMcq = Array.isArray(result.mcqDetails) && result.mcqDetails.length > 0;
  const subjectiveList =
    Array.isArray(result.subjectiveQuestions) && result.subjectiveQuestions.length > 0
      ? result.subjectiveQuestions
      : result.questions;

  const scoreParts: string[] = [];
  if (typeof result.mcqMax === 'number' && result.mcqMax > 0) {
    scoreParts.push(`MCQ: ${result.mcqAwarded ?? 0}/${result.mcqMax}`);
  }
  if (typeof result.subjectiveMax === 'number' && result.subjectiveMax > 0) {
    scoreParts.push(`Subjective: ${result.subjectiveAwarded ?? 0}/${result.subjectiveMax}`);
  }
  scoreParts.push(`Total: ${result.totalAwarded} / ${result.totalMax} (${result.percentage}%)`);

  const lines = [
    'Al-Ham Nibras — Published by Hammad Saleem',
    `${result.schoolName} | Teacher: ${result.teacherName}`,
    `Subject: ${result.subject} (${result.detectedMedium} Medium) | Mode: ${modeText}`,
    ...(formatText ? [`Format: ${formatText}`] : []),
    `Student: ${result.studentName}${result.rollNumber ? ` (Roll No: ${result.rollNumber})` : ''}${sheetsText ? ` | ${sheetsText}` : ''}`,
    scoreParts.join(' | '),
    '',
  ];

  if (hasMcq && result.mcqDetails) {
    lines.push('MCQ | Marked | Key | Status | Marks | Reason');
    for (const m of result.mcqDetails) {
      lines.push(
        `${m.questionNumber} | ${m.studentOption || '-'} | ${m.correctOption || '-'} | ${m.status} | ${m.marksAwarded}/${m.maxMarks} | ${m.reason}`,
      );
    }
    lines.push('');
  }

  lines.push('Question | Marks | Mistake Note');
  for (const q of subjectiveList) {
    lines.push(`${q.questionNumber} | ${q.marksAwarded}/${q.maxMarks} | ${q.remarks}`);
  }
  return lines.join('\n');
}

export const StudentResultCard: React.FC<StudentResultCardProps> = ({
  result,
  onPrint,
  onDelete,
  isPrintPreview = false,
}) => {
  const [copied, setCopied] = useState(false);
  const isUrdu = result.detectedMedium === 'Urdu';
  const dateLabel = new Date(result.checkedAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const mcqDetails = Array.isArray(result.mcqDetails) ? result.mcqDetails : [];
  const hasMcq = mcqDetails.length > 0;
  const subjectiveRows =
    Array.isArray(result.subjectiveQuestions) && result.subjectiveQuestions.length > 0
      ? result.subjectiveQuestions
      : hasMcq
      ? result.questions.filter((q) => q.section !== 'MCQ')
      : result.questions;

  const hasSplitScores =
    (typeof result.mcqMax === 'number' && result.mcqMax > 0) ||
    (typeof result.subjectiveMax === 'number' && result.subjectiveMax > 0 && hasMcq);

  const handleCopyOrShare = async () => {
    const text = formatResultPlainText(result);
    if (!isPrintPreview && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${result.studentName} — ${result.subject} Result`,
          text,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall through to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback textarea copy
      const el = document.createElement('textarea');
      el.value = text;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const scoreTone =
    result.percentage >= 80
      ? 'text-emerald-700'
      : result.percentage >= 50
      ? 'text-slate-900'
      : 'text-red-700';

  const sheetFormatLabel =
    result.sheetFormat === 'e-sheet'
      ? `Board E-Sheet${result.paperCode ? ` · Code ${result.paperCode}` : ''}`
      : result.sheetFormat === 'plain'
      ? 'Plain Paper / Sadi Sheet'
      : '';

  return (
    <article
      className={`rounded-2xl border border-slate-200 bg-white overflow-hidden ${
        isPrintPreview ? 'print-only-target border-slate-300' : 'shadow-sm'
      }`}
    >
      {/* Top Publisher Strip */}
      <div className="border-b border-emerald-100 bg-emerald-50/60 px-4 py-1.5 text-center">
        <span className="text-[11px] font-medium tracking-wide text-emerald-900/85">
          Published by Hammad Saleem
        </span>
      </div>

      {/* Card Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 border-b border-slate-100">
        <div className="flex items-start gap-3 min-w-0">
          <div className="shrink-0 mt-0.5">
            <BrandLogo size={38} />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="font-semibold text-emerald-700">Al-Ham Nibras</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{result.schoolName}</span>
              <span aria-hidden="true">·</span>
              <span>{result.teacherName}</span>
            </div>
            <h3 className="mt-1 text-lg font-bold text-slate-900 leading-tight truncate">
              {result.studentName}
              {result.rollNumber ? (
                <span className="ml-2 font-mono text-sm font-medium text-slate-500">
                  #{result.rollNumber}
                </span>
              ) : null}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
              <span className="font-medium text-slate-800">{result.subject}</span>
              <span aria-hidden="true">·</span>
              <span>{result.detectedMedium} Medium</span>
              <span aria-hidden="true">·</span>
              <span>
                {result.checkingMode === 'strict' ? 'Strict Checking' : 'Fair Notes Checking'}
              </span>
              {sheetFormatLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-emerald-800">{sheetFormatLabel}</span>
                </>
              )}
              {result.sheetNumbers.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Sheets: {result.sheetNumbers.join(', ')}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{dateLabel}</span>
            </div>
          </div>
        </div>

        {/* Total Marks & Percentage */}
        <div className="flex sm:flex-col items-baseline sm:items-end justify-between sm:justify-center gap-2 shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
          <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 leading-none">
            {result.totalAwarded}
            <span className="text-base font-medium text-slate-400"> / {result.totalMax}</span>
          </div>
          <div className={`font-mono text-sm font-semibold tabular-nums ${scoreTone}`}>
            {result.percentage}%
          </div>
        </div>
      </div>

      {/* MCQ / Subjective Score Breakdown Strip */}
      {hasSplitScores && (
        <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
          <div className="px-4 py-2.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              MCQ Score
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
              {typeof result.mcqMax === 'number' && result.mcqMax > 0
                ? `${result.mcqAwarded ?? 0} / ${result.mcqMax}`
                : '—'}
            </div>
          </div>
          <div className="px-4 py-2.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Subjective
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900">
              {typeof result.subjectiveMax === 'number' && result.subjectiveMax > 0
                ? `${result.subjectiveAwarded ?? 0} / ${result.subjectiveMax}`
                : '—'}
            </div>
          </div>
          <div className="px-4 py-2.5 text-center">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Total Marks
            </div>
            <div className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${scoreTone}`}>
              {result.totalAwarded} / {result.totalMax}
            </div>
          </div>
        </div>
      )}

      {/* MCQ Breakdown Table (when E-Sheet / MCQ key graded) */}
      {hasMcq && (
        <div className="border-b border-slate-200">
          <div className="px-4 py-2 bg-emerald-50/50 border-b border-emerald-100 flex items-center justify-between gap-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-emerald-900">
              MCQ Breakdown
              {result.paperCode ? ` — Paper Code ${result.paperCode}` : ''}
            </h4>
            <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-800">
              {result.mcqAwarded ?? 0} / {result.mcqMax ?? 0}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2 px-3 w-16 whitespace-nowrap">Q#</th>
                  <th className="py-2 px-3 w-24 whitespace-nowrap text-center">Marked</th>
                  <th className="py-2 px-3 w-20 whitespace-nowrap text-center">Key</th>
                  <th className="py-2 px-3 w-36 whitespace-nowrap">Status</th>
                  <th className="py-2 px-3 w-16 whitespace-nowrap text-center">Marks</th>
                  <th className="py-2 px-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {mcqDetails.map((m, idx) => {
                  const isCorrect = m.status === 'Correct';
                  const isInvalid = m.status === 'Double Marked / Invalid';
                  return (
                    <tr
                      key={`${m.questionNumber}-${idx}`}
                      className={
                        isInvalid
                          ? 'bg-amber-50/60'
                          : !isCorrect
                          ? 'bg-red-50/40'
                          : ''
                      }
                    >
                      <td className="py-2 px-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {m.questionNumber}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {m.studentOption || '—'}
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        {m.correctOption || '—'}
                      </td>
                      <td className="py-2 px-3 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            isCorrect
                              ? 'text-emerald-700'
                              : isInvalid
                              ? 'text-amber-800'
                              : 'text-red-700'
                          }
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                        <span className={isCorrect ? 'text-emerald-700' : 'text-red-700'}>
                          {m.marksAwarded}
                        </span>
                        <span className="text-slate-400">/{m.maxMarks}</span>
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-700 leading-snug">
                        {m.reason || (isCorrect ? 'Correct option selected.' : 'Incorrect option.')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Question-wise Compact Subjective Table (NO question rewriting, NO answer rewriting) */}
      {subjectiveRows.length > 0 && (
        <div className="overflow-x-auto">
          {hasMcq && (
            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                Subjective Breakdown
              </h4>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                {result.subjectiveAwarded ?? 0} / {result.subjectiveMax ?? 0}
              </span>
            </div>
          )}
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4 w-24 sm:w-28 whitespace-nowrap">Question No.</th>
                <th className="py-2.5 px-3 w-20 sm:w-24 whitespace-nowrap text-center">Marks</th>
                <th className="py-2.5 px-4">
                  {isUrdu ? '2–3 Line Mistake Note / غلطی کی نشاندہی' : '2–3 Line Mistake Note / Deduction Reason'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subjectiveRows.map((q, idx) => {
                const full = q.marksAwarded >= q.maxMarks;
                return (
                  <tr
                    key={`${q.questionNumber}-${idx}`}
                    className={`align-top ${!full ? 'bg-red-50/25' : ''}`}
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                      {q.questionNumber}
                    </td>
                    <td className="py-3 px-3 text-center font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                      <span className={full ? 'text-emerald-700' : 'text-red-700'}>
                        {q.marksAwarded}
                      </span>
                      <span className="text-slate-400"> / {q.maxMarks}</span>
                    </td>
                    <td
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      className={`py-3 px-4 text-xs sm:text-[13px] leading-relaxed text-slate-700 ${
                        isUrdu ? 'font-urdu text-right' : ''
                      }`}
                    >
                      {q.remarks || (full ? 'All required key points are correct.' : 'Incomplete answer.')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer Actions (hidden when printing) */}
      {!isPrintPreview && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50/70 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onPrint(result)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer min-h-[38px]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyOrShare()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer min-h-[38px]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                    <Share2 className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>Copy / Share</span>
                </>
              )}
            </button>
          </div>

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(result.id)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-500 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
              title="Delete result"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
};
