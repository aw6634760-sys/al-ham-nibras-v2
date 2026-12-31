import React, {useRef, useState} from 'react';
import {
  Camera,
  Upload,
  Trash2,
  Loader2,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ScanLine,
  ShieldCheck,
  BookOpenCheck,
  Layers,
  Printer,
  AlertTriangle,
} from 'lucide-react';
import type {
  CheckingMode,
  DetectedMedium,
  GradedMcqItem,
  GradedQuestion,
  QuestionPaperData,
  SessionInfo,
  SheetFormat,
  SolvedMcqKey,
  StudentResultFile,
  Subject,
  UploadedSheet,
} from '@/src/types/app';
import {
  compressImageFile,
  formatBytes,
  type CompressedImageResult,
} from '@/src/utils/imageCompressor';
import {createId} from '@/src/utils/crypto';
import {SmartCameraScanner} from '@/src/components/SmartCameraScanner';
import {CompactResultsTable} from '@/src/components/CompactResultsTable';
import {ResultDetailModal} from '@/src/components/ResultDetailModal';
import {OfflineBanner} from '@/src/components/OfflineBanner';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface PaperCheckingTabProps {
  session: SessionInfo;
  subject: Subject;
  checkingMode: CheckingMode;
  onCheckingModeChange: (mode: CheckingMode) => void;
  questionPaper: QuestionPaperData | null;
  mcqKeys: SolvedMcqKey[];
  sheets: UploadedSheet[];
  onSheetsChange: React.Dispatch<React.SetStateAction<UploadedSheet[]>>;
  latestBatchResults: StudentResultFile[];
  onBatchComplete: (results: StudentResultFile[]) => Promise<void>;
  apiKey: string;
  geminiModel: string;
  onModelDetected: (model: string) => void;
  isOnline: boolean;
  onOpenApiSettings: () => void;
  onPrintResult: (result: StudentResultFile) => void;
  onPrintBatch: (results: StudentResultFile[], title: string) => void;
  onDeleteResult: (id: string) => void;
  onClearAllResults: () => void;
  onOpenResultsTab: () => void;
}

export const PaperCheckingTab: React.FC<PaperCheckingTabProps> = ({
  session,
  subject,
  checkingMode,
  onCheckingModeChange,
  questionPaper,
  mcqKeys,
  sheets,
  onSheetsChange,
  latestBatchResults,
  onBatchComplete,
  apiKey,
  geminiModel,
  onModelDetected,
  isOnline,
  onOpenApiSettings,
  onPrintResult,
  onPrintBatch,
  onDeleteResult,
  onClearAllResults,
  onOpenResultsTab,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [progressNote, setProgressNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedResult, setSelectedResult] = useState<StudentResultFile | null>(null);
  const [showAllSheets, setShowAllSheets] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const renumber = (list: UploadedSheet[]): UploadedSheet[] =>
    list.map((s, idx) => ({...s, sheetNumber: idx + 1}));

  const handleUploadSheets = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setCompressing(true);
    try {
      const additions: UploadedSheet[] = [];
      let totalBytes = 0;
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file);
        totalBytes += compressed.sizeBytes;
        additions.push({
          id: createId('sh'),
          sheetNumber: sheets.length + additions.length + 1,
          dataUrl: compressed.dataUrl,
          sizeBytes: compressed.sizeBytes,
          source: 'upload',
          addedAt: new Date().toISOString(),
        });
      }
      if (additions.length > 0) {
        onSheetsChange((prev) => renumber([...prev, ...additions]));
        setProgressNote(
          `Compressed & added ${additions.length} sheet${additions.length > 1 ? 's' : ''} (${formatBytes(totalBytes)} total).`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process uploaded sheets.');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleScannerCapture = (
    res: CompressedImageResult,
    source: 'camera' | 'auto-scan',
  ) => {
    onSheetsChange((prev) => {
      const next: UploadedSheet = {
        id: createId('sh'),
        sheetNumber: prev.length + 1,
        dataUrl: res.dataUrl,
        sizeBytes: res.sizeBytes,
        source,
        addedAt: new Date().toISOString(),
      };
      return renumber([...prev, next]);
    });
  };

  const moveSheet = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sheets.length) return;
    const copy = [...sheets];
    const tmp = copy[index];
    copy[index] = copy[target];
    copy[target] = tmp;
    onSheetsChange(renumber(copy));
  };

  const removeSheet = (id: string) => {
    onSheetsChange(renumber(sheets.filter((s) => s.id !== id)));
  };

  const handleCheckAllSheets = async () => {
    setError(null);
    setProgressNote(null);

    if (!isOnline) {
      setError(
        'Internet / Wi-Fi is offline. Connect to internet to check new papers (You can still view all saved results offline).',
      );
      return;
    }
    if (!apiKey) {
      onOpenApiSettings();
      return;
    }
    if (sheets.length === 0) {
      setError('Please upload or auto-scan at least one student answer sheet first.');
      return;
    }

    setChecking(true);
    setProgressNote(`Scanning headers & grading ${sheets.length} sheet${sheets.length > 1 ? 's' : ''}...`);

    // Keep mobile screen awake via WakeLock API during checking
    let wakeLock: WakeLockSentinelLike | null = null;
    try {
      const nav = navigator as unknown as {
        wakeLock?: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
      };
      if (nav.wakeLock && typeof nav.wakeLock.request === 'function') {
        wakeLock = await nav.wakeLock.request('screen');
      }
    } catch {
      // WakeLock unsupported or declined — safe to ignore
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-gemini-api-key': apiKey,
      };
      if (geminiModel) {
        headers['x-gemini-model'] = geminiModel;
      }
      const res = await fetch('/api/gemini/check-sheets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject,
          detectedMedium: questionPaper?.detectedMedium || 'Auto',
          checkingMode,
          questionPaper: questionPaper
            ? {
                totalMarks: questionPaper.totalMarks,
                questions: questionPaper.questions,
              }
            : undefined,
          mcqKeys: mcqKeys
            .filter(
              (k) =>
                k.images.length > 0 ||
                k.text.trim().length > 0 ||
                (k.answerKey && Object.keys(k.answerKey).length > 0),
            )
            .map((k) => ({
              paperCode: k.paperCode.trim(),
              marksPerMcq: k.marksPerMcq,
              text: k.text,
              images: k.images,
              answerKey: k.answerKey,
            })),
          sheets: sheets.map((s) => ({
            sheetNumber: s.sheetNumber,
            image: s.dataUrl,
          })),
        }),
      });

      const data = (await res.json()) as {
        detectedMedium?: DetectedMedium;
        elapsedMs?: number;
        modelUsed?: string;
        error?: string;
        students?: Array<{
          studentName: string;
          rollNumber: string;
          sheetNumbers: number[];
          sheetFormat?: SheetFormat;
          paperCode?: string;
          mcqAwarded?: number;
          mcqMax?: number;
          subjectiveAwarded?: number;
          subjectiveMax?: number;
          mcqDetails?: GradedMcqItem[];
          subjectiveQuestions?: GradedQuestion[];
          totalAwarded: number;
          totalMax: number;
          percentage: number;
          questions: GradedQuestion[];
        }>;
      };

      if (!res.ok) {
        throw new Error(data.error || 'Sheet checking failed.');
      }

      if (data.modelUsed) {
        onModelDetected(data.modelUsed);
      }

      const students = Array.isArray(data.students) ? data.students : [];
      if (students.length === 0) {
        throw new Error('Could not detect any student answers in the provided sheets. Try clearer lighting.');
      }

      const batchId = createId('batch');
      const now = new Date().toISOString();
      const detectedMedium: DetectedMedium =
        data.detectedMedium === 'Urdu' ? 'Urdu' : questionPaper?.detectedMedium || 'English';

      const resultFiles: StudentResultFile[] = students.map((st) => ({
        id: createId('res'),
        batchId,
        ownerId: session.userId,
        teacherName: session.name,
        schoolName: session.schoolName,
        subject,
        paperTitle: questionPaper?.paperTitle || `${subject} Paper`,
        detectedMedium,
        checkingMode,
        studentName: st.studentName,
        rollNumber: st.rollNumber,
        sheetNumbers: st.sheetNumbers,
        sheetFormat: st.sheetFormat,
        paperCode: st.paperCode || '',
        mcqAwarded: st.mcqAwarded,
        mcqMax: st.mcqMax,
        subjectiveAwarded: st.subjectiveAwarded,
        subjectiveMax: st.subjectiveMax,
        mcqDetails: Array.isArray(st.mcqDetails) ? st.mcqDetails : [],
        subjectiveQuestions: Array.isArray(st.subjectiveQuestions) ? st.subjectiveQuestions : st.questions,
        totalAwarded: st.totalAwarded,
        totalMax: st.totalMax,
        percentage: st.percentage,
        questions: st.questions,
        checkedAt: now,
        elapsedMs: data.elapsedMs,
      }));

      await onBatchComplete(resultFiles);
      const secs = data.elapsedMs ? (data.elapsedMs / 1000).toFixed(1) : '12.0';
      setProgressNote(
        `Done in ${secs}s · Grouped ${sheets.length} sheets into ${resultFiles.length} student result file${
          resultFiles.length > 1 ? 's' : ''
        } & saved to Result Dashboard.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checking failed. Please try again.');
      setProgressNote(null);
    } finally {
      setChecking(false);
      if (wakeLock) {
        try {
          await wakeLock.release();
        } catch {
          // Ignore release failure
        }
      }
    }
  };

  const totalCompressedBytes = sheets.reduce((sum, s) => sum + s.sizeBytes, 0);

  return (
    <div className="space-y-6">
      {!isOnline && <OfflineBanner />}

      {/* Checking Mode Toggle Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">Checking Mode</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Subject: <strong className="text-slate-800">{subject}</strong>
              {questionPaper
                ? ` · ${questionPaper.questions.length} questions (${questionPaper.totalMarks} marks, ${questionPaper.detectedMedium})`
                : ' · No question paper rubric attached (auto-inferred marks)'}
              {mcqKeys.length > 0
                ? (() => {
                    const coded = mcqKeys.filter((k) => k.paperCode.trim().length > 0);
                    const plain = mcqKeys.some((k) => k.paperCode.trim().length === 0);
                    const verifiedCount = mcqKeys.filter(
                      (k) => k.answerKey && Object.keys(k.answerKey).length > 0,
                    ).length;
                    const verifiedTag =
                      verifiedCount > 0 ? ` · ${verifiedCount} Verified Key${verifiedCount > 1 ? 's' : ''}` : '';
                    if (coded.length > 0) {
                      return ` · ${coded.length} E-Sheet MCQ Key${coded.length > 1 ? 's' : ''} (${coded
                        .map((k) => k.paperCode)
                        .join(', ')})${verifiedTag}`;
                    }
                    return plain ? ` · 1 Default MCQ Key${verifiedTag}` : '';
                  })()
                : ''}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:min-w-[440px]">
            <button
              type="button"
              onClick={() => onCheckingModeChange('strict')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                checkingMode === 'strict'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ShieldCheck
                className={`h-4 w-4 shrink-0 mt-0.5 ${
                  checkingMode === 'strict' ? 'text-emerald-700' : 'text-slate-400'
                }`}
              />
              <div>
                <div className="text-xs font-bold">Strict Checking</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Exact keywords, spelling, formulas &amp; step marking
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onCheckingModeChange('fair')}
              className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                checkingMode === 'fair'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BookOpenCheck
                className={`h-4 w-4 shrink-0 mt-0.5 ${
                  checkingMode === 'fair' ? 'text-emerald-700' : 'text-slate-400'
                }`}
              />
              <div>
                <div className="text-xs font-bold">Normal / Fair Notes</div>
                <div className="text-[11px] text-slate-500 leading-snug">
                  Lenient concept-based marking for tests &amp; notes
                </div>
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* Sheet Capture & Upload Panel */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">Student Answer Sheets</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload 10, 20, 50+ sheets at once or use Smart Auto-Capture camera. Images compress automatically to ~150–250KB.
            </p>
          </div>
          {sheets.length > 0 && (
            <button
              type="button"
              onClick={() => onSheetsChange([])}
              className="self-start sm:self-auto text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
            >
              Clear All ({sheets.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 py-3.5 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer min-h-[50px]"
          >
            <ScanLine className="h-4 w-4" />
            <span>Smart Auto-Capture Camera</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={compressing}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-3.5 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer min-h-[50px]"
          >
            {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            <span>{compressing ? 'Compressing Sheets...' : 'Upload Answer Sheets'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleUploadSheets(e.target.files)}
          />
        </div>

        {/* Ordered Sheet Thumbnails */}
        {sheets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 py-10 px-4 text-center">
            <Camera className="h-8 w-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-700">No sheets queued yet</p>
            <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
              Scan sheets in sequence — e.g. Sheet 1 with Student A&rsquo;s name, Sheets 2–6 without a name, then Sheet 7 with Student B&rsquo;s name. AI groups every student automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Layers className="h-3.5 w-3.5 text-emerald-600" />
                {sheets.length} sheet{sheets.length > 1 ? 's' : ''} ready · {formatBytes(totalCompressedBytes)} compressed
              </span>
              <span className="text-slate-400">Use arrows to fix sheet order if needed</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(showAllSheets ? sheets : sheets.slice(0, 4)).map((sheet, idx) => (
                <div
                  key={sheet.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <div className="relative aspect-[3/4] bg-slate-100">
                    <img
                      src={sheet.dataUrl}
                      alt={`Sheet ${sheet.sheetNumber}`}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute top-1.5 left-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                      #{sheet.sheetNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSheet(sheet.id)}
                      className="absolute top-1.5 right-1.5 rounded-md bg-slate-900/75 p-1 text-white hover:bg-red-600 cursor-pointer"
                      aria-label={`Remove sheet ${sheet.sheetNumber}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between px-2 py-1.5 text-[10px] text-slate-500 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSheet(idx, -1)}
                      className="rounded p-1 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move sheet left"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <span className="font-mono tabular-nums">{formatBytes(sheet.sizeBytes)}</span>
                    <button
                      type="button"
                      disabled={idx === sheets.length - 1}
                      onClick={() => moveSheet(idx, 1)}
                      className="rounded p-1 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                      aria-label="Move sheet right"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {sheets.length > 4 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllSheets((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  {showAllSheets ? 'Show Less' : `See More (+${sheets.length - 4} more)`}
                </button>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {progressNote && !error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-800">
            {checking ? (
              <Loader2 className="h-4 w-4 shrink-0 mt-0.5 animate-spin text-emerald-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            )}
            <span>{progressNote}</span>
          </div>
        )}

        <div className="mt-5">
          <button
            type="button"
            disabled={checking || sheets.length === 0}
            onClick={() => void handleCheckAllSheets()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 px-5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 cursor-pointer min-h-[50px]"
          >
            {checking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Auto Grouping &amp; Checking Sheets (Screen Kept Awake)...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Auto Group &amp; Check All Sheets ({sheets.length})
                </span>
              </>
            )}
          </button>
        </div>
      </section>

      {/* Immediate Individual Student Result Files generated below */}
      {latestBatchResults.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Generated Student Result Files ({latestBatchResults.length})
              </h3>
              <p className="text-xs text-slate-500">
                Every student file below is automatically saved to your offline-ready Result Dashboard.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onPrintBatch(
                    latestBatchResults,
                    questionPaper?.paperTitle || `${subject} — Complete Result Sheet`,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Download Complete Result PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear All</span>
              </button>
              <button
                type="button"
                onClick={onOpenResultsTab}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                Open Full Result Dashboard
              </button>
            </div>
          </div>

          <CompactResultsTable
            results={latestBatchResults}
            onViewDetails={(res) => setSelectedResult(res)}
            onPrintResult={onPrintResult}
            onDeleteResult={onDeleteResult}
          />
        </section>
      )}

      <ResultDetailModal
        result={selectedResult}
        onClose={() => setSelectedResult(null)}
        onPrint={onPrintResult}
        onDelete={onDeleteResult}
      />

      {showClearConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="batch-clear-all-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 border border-red-100">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div>
                <h4 id="batch-clear-all-title" className="text-sm font-bold text-slate-900">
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

      {showScanner && (
        <SmartCameraScanner
          mode="batch"
          title="Smart Auto-Capture Sheet Scanner"
          initialCount={sheets.length}
          onCapture={handleScannerCapture}
          onClose={() => setShowScanner(false)}
        />
      )}
    </div>
  );
};
