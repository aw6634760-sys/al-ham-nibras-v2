import React, {useRef, useState} from 'react';
import {
  Camera,
  Upload,
  FileText,
  Trash2,
  Plus,
  Loader2,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import {
  SUBJECTS,
  type ExtractedQuestion,
  type QuestionPaperData,
  type SolvedMcqKey,
  type Subject,
} from '@/src/types/app';
import {compressImageFile, type CompressedImageResult} from '@/src/utils/imageCompressor';
import {SmartCameraScanner} from '@/src/components/SmartCameraScanner';
import {OfflineBanner} from '@/src/components/OfflineBanner';
import {McqKeysPanel} from '@/src/components/McqKeysPanel';

interface QuestionPaperSetupTabProps {
  subject: Subject;
  onSubjectChange: (subject: Subject) => void;
  paperText: string;
  onPaperTextChange: (val: string) => void;
  paperImages: string[];
  onPaperImagesChange: React.Dispatch<React.SetStateAction<string[]>>;
  mcqKeys: SolvedMcqKey[];
  onMcqKeysChange: React.Dispatch<React.SetStateAction<SolvedMcqKey[]>>;
  questionPaper: QuestionPaperData | null;
  onQuestionPaperChange: (paper: QuestionPaperData | null) => void;
  apiKey: string;
  geminiModel: string;
  onModelDetected: (model: string) => void;
  isOnline: boolean;
  onOpenApiSettings: () => void;
  onGoToChecking: () => void;
}

export const QuestionPaperSetupTab: React.FC<QuestionPaperSetupTabProps> = ({
  subject,
  onSubjectChange,
  paperText,
  onPaperTextChange,
  paperImages,
  onPaperImagesChange,
  mcqKeys,
  onMcqKeysChange,
  questionPaper,
  onQuestionPaperChange,
  apiKey,
  geminiModel,
  onModelDetected,
  isOnline,
  onOpenApiSettings,
  onGoToChecking,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [compressing, setCompressing] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setCompressing(true);
    try {
      const added: string[] = [];
      let totalBytes = 0;
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file);
        added.push(compressed.dataUrl);
        totalBytes += compressed.sizeBytes;
      }
      if (added.length > 0) {
        onPaperImagesChange((prev) => [...prev, ...added]);
        setStatusMsg(
          `Added ${added.length} compressed page${added.length > 1 ? 's' : ''} (~${Math.round(
            totalBytes / 1024 / added.length,
          )} KB each).`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compress image.');
    } finally {
      setCompressing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCameraCapture = (res: CompressedImageResult) => {
    onPaperImagesChange((prev) => [...prev, res.dataUrl]);
    setStatusMsg(`Captured & compressed (~${Math.round(res.sizeBytes / 1024)} KB).`);
  };

  const removeImage = (index: number) => {
    onPaperImagesChange(paperImages.filter((_, i) => i !== index));
  };

  const handleFastExtract = async () => {
    setError(null);
    setStatusMsg(null);

    if (!isOnline) {
      setError('Internet / Wi-Fi is offline. Connect to internet to read a new question paper.');
      return;
    }
    if (!apiKey) {
      onOpenApiSettings();
      return;
    }
    if (!paperText.trim() && paperImages.length === 0) {
      setError('Upload a question paper image, take a live photo, or paste the question paper text first.');
      return;
    }

    setExtracting(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-gemini-api-key': apiKey,
      };
      if (geminiModel) {
        headers['x-gemini-model'] = geminiModel;
      }
      const res = await fetch('/api/gemini/extract-questions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject,
          text: paperText,
          images: paperImages,
        }),
      });
      const data = (await res.json()) as {
        detectedMedium?: 'Urdu' | 'English';
        paperTitle?: string;
        totalMarks?: number;
        questions?: ExtractedQuestion[];
        elapsedMs?: number;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not read question paper.');
      }

      if (data.modelUsed) {
        onModelDetected(data.modelUsed);
      }

      const paper: QuestionPaperData = {
        subject,
        paperTitle: data.paperTitle || `${subject} Question Paper`,
        detectedMedium: data.detectedMedium === 'Urdu' ? 'Urdu' : 'English',
        totalMarks: data.totalMarks || 0,
        questions: Array.isArray(data.questions) ? data.questions : [],
        sourceText: paperText,
        sourceImages: paperImages,
        extractedAt: new Date().toISOString(),
        elapsedMs: data.elapsedMs,
      };
      onQuestionPaperChange(paper);
      const secs = data.elapsedMs ? (data.elapsedMs / 1000).toFixed(1) : '3.0';
      setStatusMsg(
        `Read ${paper.questions.length} questions in ${secs}s · Detected ${paper.detectedMedium} medium${
          data.modelUsed ? ` · ${data.modelUsed}` : ''
        }.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract question paper.');
    } finally {
      setExtracting(false);
    }
  };

  const updateQuestionField = (
    idx: number,
    field: keyof ExtractedQuestion,
    value: string | number,
  ) => {
    if (!questionPaper) return;
    const nextQuestions = questionPaper.questions.map((q, i) =>
      i === idx ? {...q, [field]: value} : q,
    );
    const totalMarks = nextQuestions.reduce((sum, q) => sum + (Number(q.maxMarks) || 0), 0);
    onQuestionPaperChange({...questionPaper, questions: nextQuestions, totalMarks});
  };

  const addQuestionRow = () => {
    const base: QuestionPaperData = questionPaper || {
      subject,
      paperTitle: `${subject} Question Paper`,
      detectedMedium: 'English',
      totalMarks: 0,
      questions: [],
      sourceText: paperText,
      sourceImages: paperImages,
      extractedAt: new Date().toISOString(),
    };
    const nextQuestions: ExtractedQuestion[] = [
      ...base.questions,
      {questionNumber: `Q${base.questions.length + 1}`, maxMarks: 5, focus: ''},
    ];
    onQuestionPaperChange({
      ...base,
      questions: nextQuestions,
      totalMarks: nextQuestions.reduce((sum, q) => sum + (Number(q.maxMarks) || 0), 0),
    });
  };

  const removeQuestionRow = (idx: number) => {
    if (!questionPaper) return;
    const nextQuestions = questionPaper.questions.filter((_, i) => i !== idx);
    onQuestionPaperChange({
      ...questionPaper,
      questions: nextQuestions,
      totalMarks: nextQuestions.reduce((sum, q) => sum + (Number(q.maxMarks) || 0), 0),
    });
  };

  return (
    <div className="space-y-6">
      {!isOnline && <OfflineBanner />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Subject & Paper Input */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-slate-900">Question Paper Setup</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              AI detects Urdu or English medium automatically and reads marks structure in 3–4 seconds without solving.
            </p>
          </div>

          {/* Subject Selector */}
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 mb-2">
              <label htmlFor="subject-select" className="text-xs font-semibold text-slate-700">
                Subject
              </label>
              <span className="text-[11px] text-emerald-700 font-medium">
                Auto Medium Detection: Urdu / English
              </span>
            </div>

            <select
              id="subject-select"
              value={subject}
              onChange={(e) => onSubjectChange(e.target.value as Subject)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 mb-2.5"
            >
              {SUBJECTS.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1.5">
              {SUBJECTS.slice(0, 8).map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => onSubjectChange(sub)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    subject === sub
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {sub}
                </button>
              ))}
            </div>
          </div>

          {/* Input Buttons: Live Camera & Manual Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-4">
            <button
              type="button"
              onClick={() => setShowCamera(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 py-3 px-4 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 cursor-pointer min-h-[46px]"
            >
              <Camera className="h-4 w-4" />
              <span>Live Camera</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={compressing}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-3 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer min-h-[46px]"
            >
              {compressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <span>{compressing ? 'Compressing...' : 'Upload Images'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleUploadFiles(e.target.files)}
            />
          </div>

          {/* Uploaded question paper thumbnails */}
          {paperImages.length > 0 && (
            <div className="mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-700 tabular-nums">
                  Attached Pages ({paperImages.length})
                </span>
                <button
                  type="button"
                  onClick={() => onPaperImagesChange([])}
                  className="text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
                >
                  Clear all
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {paperImages.map((src, i) => (
                  <div
                    key={`${i}-${src.slice(-16)}`}
                    className="group relative aspect-[3/4] overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                  >
                    <img
                      src={src}
                      alt={`Question paper page ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-1 left-1 rounded bg-slate-900/75 px-1.5 py-0.5 font-mono text-[10px] text-white">
                      P{i + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeImage(i)}
                      className="absolute top-1 right-1 rounded-md bg-slate-900/75 p-1 text-white hover:bg-red-600 cursor-pointer"
                      aria-label={`Remove page ${i + 1}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Optional Text Input */}
          <div className="mb-4">
            <label htmlFor="paper-text" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
              <FileText className="h-3.5 w-3.5 text-slate-400" />
              <span>Manual Text Input (Optional)</span>
            </label>
            <textarea
              id="paper-text"
              rows={4}
              value={paperText}
              onChange={(e) => onPaperTextChange(e.target.value)}
              placeholder="Paste question paper text here (English or Urdu)..."
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 resize-y"
            />
          </div>

          {error && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {statusMsg && !error && (
            <div className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{statusMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleFastExtract()}
            disabled={extracting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 cursor-pointer min-h-[48px]"
          >
            {extracting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Reading Paper Fast...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Read Question Paper (Fast)</span>
              </>
            )}
          </button>
        </section>

        {/* Right: Extracted Question Structure */}
        <section className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">Extracted Rubric Summary</h3>
              {questionPaper ? (
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {questionPaper.subject} · {questionPaper.detectedMedium} Medium ·{' '}
                  {questionPaper.totalMarks} Total Marks
                  {questionPaper.elapsedMs ? ` · ${(questionPaper.elapsedMs / 1000).toFixed(1)}s` : ''}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500">
                  Compact question numbers, max marks, and short rubric cues appear here.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={addQuestionRow}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Row</span>
            </button>
          </div>

          {!questionPaper || questionPaper.questions.length === 0 ? (
            <div className="py-12 text-center">
              <FileText className="h-9 w-9 text-slate-300 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-slate-700">No question paper read yet</p>
              <p className="mt-1 text-xs text-slate-500 max-w-xs mx-auto">
                Add a photo or text on the left and press &ldquo;Read Question Paper (Fast)&rdquo;, or add rows manually.
              </p>
              <button
                type="button"
                onClick={onGoToChecking}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <span>Skip to Sheet Checking</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 pr-2 w-20">Q. No</th>
                      <th className="py-2 px-2 w-20">Marks</th>
                      <th className="py-2 pl-2">Expected Focus (No Solving)</th>
                      <th className="py-2 w-9" aria-label="Delete" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {questionPaper.questions.map((q, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pr-2">
                          <input
                            type="text"
                            value={q.questionNumber}
                            onChange={(e) => updateQuestionField(idx, 'questionNumber', e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={q.maxMarks}
                            onChange={(e) =>
                              updateQuestionField(idx, 'maxMarks', Math.max(0.5, Number(e.target.value) || 0))
                            }
                            className="w-full rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
                          />
                        </td>
                        <td className="py-2 pl-2">
                          <input
                            type="text"
                            dir={questionPaper.detectedMedium === 'Urdu' ? 'rtl' : 'ltr'}
                            value={q.focus}
                            onChange={(e) => updateQuestionField(idx, 'focus', e.target.value)}
                            placeholder="Short rubric cue"
                            className={`w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none ${
                              questionPaper.detectedMedium === 'Urdu' ? 'font-urdu text-right' : ''
                            }`}
                          />
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => removeQuestionRow(idx)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            aria-label="Remove question"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 border-t border-slate-100">
                <span className="text-xs text-slate-600 tabular-nums">
                  Total Marks: <strong className="text-slate-900">{questionPaper.totalMarks}</strong> · Medium:{' '}
                  <strong className="text-emerald-700">{questionPaper.detectedMedium}</strong>
                </span>
                <button
                  type="button"
                  onClick={onGoToChecking}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer min-h-[44px]"
                >
                  <span>Next: Sheets &amp; Checking</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Solved MCQ Sheets / Answer Keys (E-Sheet 4-Digit Codes or Single Plain-Paper Key) */}
      <McqKeysPanel
        mcqKeys={mcqKeys}
        onMcqKeysChange={onMcqKeysChange}
        apiKey={apiKey}
        geminiModel={geminiModel}
        onModelDetected={onModelDetected}
        isOnline={isOnline}
        onOpenApiSettings={onOpenApiSettings}
      />

      {showCamera && (
        <SmartCameraScanner
          mode="batch"
          title="Scan Question Paper Pages"
          initialCount={paperImages.length}
          onCapture={(res) => handleCameraCapture(res)}
          onClose={() => setShowCamera(false)}
        />
      )}
    </div>
  );
};
