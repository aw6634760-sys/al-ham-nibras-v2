import React from 'react';
import {BrandLogo} from '@/src/components/BrandLogo';
import type {StudentResultFile} from '@/src/types/app';

interface BatchResultReportProps {
  title: string;
  schoolName: string;
  subject: string;
  results: StudentResultFile[];
}

function getGrade(percentage: number): string {
  if (percentage >= 80) return 'A+';
  if (percentage >= 70) return 'A';
  if (percentage >= 60) return 'B';
  if (percentage >= 50) return 'C';
  if (percentage >= 40) return 'D';
  return 'F';
}

function formatScore(awarded?: number, max?: number): string {
  if (typeof max !== 'number' || max <= 0) return '—';
  return `${awarded ?? 0}/${max}`;
}

export const BatchResultReport: React.FC<BatchResultReportProps> = ({
  title,
  schoolName,
  subject,
  results,
}) => {
  const totalStudents = results.length;
  const avgPct =
    totalStudents > 0
      ? Math.round((results.reduce((sum, r) => sum + r.percentage, 0) / totalStudents) * 10) / 10
      : 0;
  const passedCount = results.filter((r) => r.percentage >= 40).length;
  const highestPct =
    totalStudents > 0 ? Math.max(...results.map((r) => r.percentage)) : 0;

  const formattedDate = new Date().toLocaleDateString('en-PK', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="w-full max-w-[960px] mx-auto bg-white text-slate-900 border border-emerald-200 rounded-2xl overflow-hidden">
      {/* Subtle Top Credit Strip */}
      <div className="border-b border-emerald-100 bg-emerald-50/70 py-1.5 px-4 text-center">
        <span className="text-[11px] font-medium tracking-wide text-emerald-900">
          Published by Hammad Saleem
        </span>
      </div>

      {/* Report Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5">
        <div className="flex items-center gap-3">
          <BrandLogo size={42} />
          <div>
            <div className="text-lg font-bold tracking-tight text-slate-900">
              {schoolName || 'Al-Ham Nibras'}
            </div>
            <div className="text-sm font-semibold text-emerald-700">
              {title || `${subject} — Complete Result Sheet`}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Subject: {subject} · Report Date: {formattedDate}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 text-right tabular-nums">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Students
            </div>
            <div className="font-mono text-lg font-bold text-slate-900">{totalStudents}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Class Avg
            </div>
            <div className="font-mono text-lg font-bold text-emerald-700">{avgPct}%</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Pass / High
            </div>
            <div className="font-mono text-lg font-bold text-slate-900">
              {passedCount} · {highestPct}%
            </div>
          </div>
        </div>
      </div>

      {/* Consolidated Marks Table */}
      <div className="px-4 py-4">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-700">
              <th className="py-2.5 px-2.5 w-10">#</th>
              <th className="py-2.5 px-2.5 whitespace-nowrap">Roll No</th>
              <th className="py-2.5 px-2.5">Student Name</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">MCQ Marks</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Subjective Marks</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Total Marks</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Percentage</th>
              <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Grade</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {results.map((r, idx) => {
              const hasMcq = typeof r.mcqMax === 'number' && r.mcqMax > 0;
              const hasSubj = typeof r.subjectiveMax === 'number' && r.subjectiveMax > 0;
              const mcqDisplay = formatScore(r.mcqAwarded, r.mcqMax);
              const subjDisplay = hasSubj
                ? formatScore(r.subjectiveAwarded, r.subjectiveMax)
                : !hasMcq
                ? `${r.totalAwarded}/${r.totalMax}`
                : '—';
              const grade = getGrade(r.percentage);

              return (
                <tr key={r.id} className="break-inside-avoid">
                  <td className="py-2 px-2.5 font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                  <td className="py-2 px-2.5 font-mono font-medium text-slate-800 whitespace-nowrap">
                    {r.rollNumber || '—'}
                  </td>
                  <td className="py-2 px-2.5 font-semibold text-slate-900">
                    {r.studentName}
                    {r.paperCode ? (
                      <span className="ml-1.5 font-mono text-[10px] font-normal text-slate-500">
                        (Code {r.paperCode})
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {mcqDisplay}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {subjDisplay}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    {r.totalAwarded}/{r.totalMax}
                  </td>
                  <td className="py-2 px-2.5 text-right font-mono font-semibold tabular-nums text-slate-800 whitespace-nowrap">
                    {r.percentage}%
                  </td>
                  <td className="py-2 px-2.5 text-center whitespace-nowrap">
                    <span
                      className={`inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-bold border ${
                        grade === 'F'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {grade}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Signature / Footer Strip */}
      <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/60 px-6 py-4 text-[11px] text-slate-600">
        <div>Generated by Al-Ham Nibras · {formattedDate}</div>
        <div className="border-t border-slate-400 pt-1 px-6 font-medium text-slate-700">
          Teacher / Principal Signature
        </div>
      </div>
    </div>
  );
};
