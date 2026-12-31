import React, {useRef, useState} from 'react';
import {
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {SolvedMcqKey} from '@/src/types/app';
import {compressImageFile, type CompressedImageResult} from '@/src/utils/imageCompressor';
import {createId} from '@/src/utils/crypto';
import {SmartCameraScanner} from '@/src/components/SmartCameraScanner';

interface McqKeysPanelProps {
  mcqKeys: SolvedMcqKey[];
  onMcqKeysChange: React.Dispatch<React.SetStateAction<SolvedMcqKey[]>>;
  apiKey: string;
  geminiModel: string;
  onModelDetected: (model: string) => void;
  isOnline: boolean;
  onOpenApiSettings: () => void;
}

const MCQ_OPTIONS = ['A', 'B', 'C', 'D'] as const;

function parseTypedKeyMap(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const regex = /(\d+)\s*[:.\-=\s]\s*\(?([A-Da-d])\)?(?![A-Za-z])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(raw)) !== null) {
    out[String(Number(m[1]))] = m[2].toUpperCase();
  }
  return out;
}

function sortedKeyEntries(map: Record<string, string>): Array<[string, string]> {
  return Object.entries(map).sort((a, b) => Number(a[0]) - Number(b[0]));
}

export const McqKeysPanel: React.FC<McqKeysPanelProps> = ({
  mcqKeys,
  onMcqKeysChange,
  apiKey,
  geminiModel,
  onModelDetected,
  isOnline,
  onOpenApiSettings,
}) => {
  const hasCodedKeys = mcqKeys.some((k) => k.paperCode.trim().length > 0);
  const hasPlainKey = mcqKeys.some((k) => k.paperCode.trim().length === 0);

  const [mode, setMode] = useState<'e-sheet' | 'plain'>(() =>
    hasPlainKey && !hasCodedKeys ? 'plain' : 'e-sheet',
  );
  const [newCode, setNewCode] = useState('');
  const [newMarksPerMcq, setNewMarksPerMcq] = useState<number>(1);
  const [cameraTargetId, setCameraTargetId] = useState<string | null>(null);
  const [uploadingForId, setUploadingForId] = useState<string | null>(null);
  const [extractingForId, setExtractingForId] = useState<string | null>(null);
  const [extractNotice, setExtractNotice] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const handleExtractKeyTicks = async (entry: SolvedMcqKey, isPlain: boolean) => {
    setError(null);
    if (!isOnline) {
      setError('Internet / Wi-Fi is offline. Connect to read MCQ answer key ticks/circles.');
      return;
    }
    if (!apiKey) {
      onOpenApiSettings();
      return;
    }
    if (entry.images.length === 0 && !entry.text.trim()) {
      setError('Upload or scan the solved MCQ sheet image (or type the key) first.');
      return;
    }
    setExtractingForId(entry.id);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-gemini-api-key': apiKey,
      };
      if (geminiModel) headers['x-gemini-model'] = geminiModel;
      const res = await fetch('/api/gemini/extract-mcq-key', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          paperCode: entry.paperCode,
          text: entry.text,
          images: entry.images,
        }),
      });
      const data = (await res.json()) as {
        answerKey?: Record<string, string>;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not extract MCQ key ticks/circles.');
      }
      if (data.modelUsed) onModelDetected(data.modelUsed);
      const map = data.answerKey && typeof data.answerKey === 'object' ? data.answerKey : {};
      const count = Object.keys(map).length;
      if (count === 0) {
        throw new Error('No clear tick marks or circled options found. Try clearer lighting or enter manually.');
      }
      if (isPlain && !plainKey) {
        onMcqKeysChange((prev) => [
          {...entry, answerKey: map},
          ...prev.filter((k) => k.paperCode.trim().length > 0),
        ]);
      } else {
        updateKeyEntry(entry.id, {answerKey: map});
      }
      setExtractNotice((prev) => ({
        ...prev,
        [entry.id]: `Extracted ${count} answers — tap any box below to verify or fix.`,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MCQ key extraction failed.');
    } finally {
      setExtractingForId(null);
    }
  };

  const cycleAnswerOption = (entry: SolvedMcqKey, qNum: string, isPlain: boolean) => {
    const currentMap = {...(entry.answerKey || parseTypedKeyMap(entry.text))};
    const cur = (currentMap[qNum] || 'A').toUpperCase();
    const idx = MCQ_OPTIONS.indexOf(cur as (typeof MCQ_OPTIONS)[number]);
    const next = MCQ_OPTIONS[(idx + 1) % MCQ_OPTIONS.length];
    currentMap[qNum] = next;
    const textStr = sortedKeyEntries(currentMap)
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');
    if (isPlain && !plainKey) {
      onMcqKeysChange((prev) => [
        {...entry, answerKey: currentMap, text: textStr},
        ...prev.filter((k) => k.paperCode.trim().length > 0),
      ]);
    } else {
      updateKeyEntry(entry.id, {answerKey: currentMap, text: textStr});
    }
  };

  const addAnswerKeyQuestion = (entry: SolvedMcqKey, isPlain: boolean) => {
    const currentMap = {...(entry.answerKey || parseTypedKeyMap(entry.text))};
    const maxQ = Object.keys(currentMap).reduce((m, k) => Math.max(m, Number(k) || 0), 0);
    currentMap[String(maxQ + 1)] = 'A';
    const textStr = sortedKeyEntries(currentMap)
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');
    if (isPlain && !plainKey) {
      onMcqKeysChange((prev) => [
        {...entry, answerKey: currentMap, text: textStr},
        ...prev.filter((k) => k.paperCode.trim().length > 0),
      ]);
    } else {
      updateKeyEntry(entry.id, {answerKey: currentMap, text: textStr});
    }
  };

  const codedKeys = mcqKeys.filter((k) => k.paperCode.trim().length > 0);
  const plainKey = mcqKeys.find((k) => k.paperCode.trim().length === 0) || null;

  const ensurePlainKey = (): SolvedMcqKey => {
    if (plainKey) return plainKey;
    const created: SolvedMcqKey = {
      id: createId('mcq'),
      paperCode: '',
      label: 'Default Plain-Paper MCQ Key',
      images: [],
      text: '',
      marksPerMcq: 1,
      addedAt: new Date().toISOString(),
    };
    onMcqKeysChange((prev) => [created, ...prev.filter((k) => k.paperCode.trim().length > 0)]);
    return created;
  };

  const handleAddCodedKey = () => {
    setError(null);
    const digits = newCode.replace(/\D/g, '').slice(0, 4);
    if (digits.length !== 4) {
      setError('Enter a valid 4-digit Paper Code (e.g., 1978 or 8938).');
      return;
    }
    if (mcqKeys.some((k) => k.paperCode.trim() === digits)) {
      setError(`Paper Code ${digits} is already added.`);
      return;
    }
    const created: SolvedMcqKey = {
      id: createId('mcq'),
      paperCode: digits,
      label: `Paper Code ${digits}`,
      images: [],
      text: '',
      marksPerMcq: Math.max(0.5, Number(newMarksPerMcq) || 1),
      addedAt: new Date().toISOString(),
    };
    onMcqKeysChange((prev) => [...prev, created]);
    setNewCode('');
  };

  const updateKeyEntry = (id: string, patch: Partial<SolvedMcqKey>) => {
    onMcqKeysChange((prev) => prev.map((k) => (k.id === id ? {...k, ...patch} : k)));
  };

  const removeKeyEntry = (id: string) => {
    onMcqKeysChange((prev) => prev.filter((k) => k.id !== id));
  };

  const handleUploadKeyImages = async (targetId: string, files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploadingForId(targetId);
    try {
      const added: string[] = [];
      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file);
        added.push(compressed.dataUrl);
      }
      if (added.length > 0) {
        onMcqKeysChange((prev) => {
          const exists = prev.some((k) => k.id === targetId);
          if (!exists) {
            return [
              ...prev,
              {
                id: targetId,
                paperCode: '',
                label: 'Default Plain-Paper MCQ Key',
                images: added,
                text: '',
                marksPerMcq: 1,
                addedAt: new Date().toISOString(),
              },
            ];
          }
          return prev.map((k) =>
            k.id === targetId ? {...k, images: [...k.images, ...added]} : k,
          );
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compress MCQ key image.');
    } finally {
      setUploadingForId(null);
      const input = fileInputRefs.current[targetId];
      if (input) input.value = '';
    }
  };

  const handleCameraCapture = (res: CompressedImageResult) => {
    if (!cameraTargetId) return;
    const tid = cameraTargetId;
    onMcqKeysChange((prev) => {
      const exists = prev.some((k) => k.id === tid);
      if (!exists) {
        return [
          ...prev,
          {
            id: tid,
            paperCode: '',
            label: 'Default Plain-Paper MCQ Key',
            images: [res.dataUrl],
            text: '',
            marksPerMcq: 1,
            addedAt: new Date().toISOString(),
          },
        ];
      }
      return prev.map((k) =>
        k.id === tid ? {...k, images: [...k.images, res.dataUrl]} : k,
      );
    });
  };

  const removeKeyImage = (targetId: string, imgIndex: number) => {
    onMcqKeysChange((prev) =>
      prev.map((k) =>
        k.id === targetId
          ? {...k, images: k.images.filter((_, idx) => idx !== imgIndex)}
          : k,
      ),
    );
  };

  const activeCameraEntry = mcqKeys.find((k) => k.id === cameraTargetId) || null;
  const plainTargetId = plainKey?.id || 'mcq_plain_default';

  const renderKeyCard = (entry: SolvedMcqKey, isPlain: boolean) => {
    const isUploading = uploadingForId === entry.id;
    const hasContent = entry.images.length > 0 || entry.text.trim().length > 0;
    return (
      <div
        key={entry.id}
        className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-bold border ${
                isPlain
                  ? 'bg-slate-100 text-slate-800 border-slate-200'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              {isPlain ? 'Standard Key (No Code)' : `Code: ${entry.paperCode}`}
            </span>
            {hasContent && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Ready
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
              <span>Marks/MCQ</span>
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={entry.marksPerMcq}
                onChange={(e) =>
                  updateKeyEntry(entry.id, {
                    marksPerMcq: Math.max(0.5, Number(e.target.value) || 1),
                  })
                }
                className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => removeKeyEntry(entry.id)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
              title={isPlain ? 'Clear standard MCQ key' : `Remove Paper Code ${entry.paperCode}`}
              aria-label={isPlain ? 'Clear standard MCQ key' : `Remove Paper Code ${entry.paperCode}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              if (isPlain && !plainKey) ensurePlainKey();
              setCameraTargetId(entry.id);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-white py-2 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Scan MCQ Key</span>
          </button>

          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRefs.current[entry.id]?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white py-2 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{isUploading ? 'Compressing...' : 'Upload Key Image'}</span>
          </button>
          <input
            ref={(el) => {
              fileInputRefs.current[entry.id] = el;
            }}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => void handleUploadKeyImages(entry.id, e.target.files)}
          />
        </div>

        {entry.images.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {entry.images.map((src, idx) => (
              <div
                key={`${entry.id}-${idx}-${src.slice(-12)}`}
                className="relative aspect-[3/4] overflow-hidden rounded-lg border border-slate-200 bg-white"
              >
                <img
                  src={src}
                  alt={`${isPlain ? 'Standard' : entry.paperCode} MCQ key page ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeKeyImage(entry.id, idx)}
                  className="absolute top-1 right-1 rounded bg-slate-900/75 p-1 text-white hover:bg-red-600 cursor-pointer"
                  aria-label="Remove key image"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div>
          <label
            htmlFor={`mcq-text-${entry.id}`}
            className="block text-[11px] font-medium text-slate-600 mb-1"
          >
            Optional Typed Answer Key (e.g. 1:A, 2:B, 3:C, 4:D)
          </label>
          <textarea
            id={`mcq-text-${entry.id}`}
            rows={2}
            value={entry.text}
            onChange={(e) => {
              const parsed = parseTypedKeyMap(e.target.value);
              const patch: Partial<SolvedMcqKey> = {
                text: e.target.value,
                ...(Object.keys(parsed).length > 0 ? {answerKey: parsed} : {}),
              };
              if (isPlain && !plainKey) {
                onMcqKeysChange((prev) => [
                  {...entry, ...patch},
                  ...prev.filter((k) => k.paperCode.trim().length > 0),
                ]);
              } else {
                updateKeyEntry(entry.id, patch);
              }
            }}
            placeholder="1:A, 2:C, 3:B, 4:D, 5:A ..."
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100 resize-y"
          />
        </div>

        {/* Phase 1: Extract Verified Answer Key from Ticks / Circles */}
        <button
          type="button"
          disabled={extractingForId === entry.id || (!entry.images.length && !entry.text.trim())}
          onClick={() => void handleExtractKeyTicks(entry, isPlain)}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer min-h-[38px]"
        >
          {extractingForId === entry.id ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Reading Ticks / Circles...</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              <span>Extract Answer Key (Ticks / Circles)</span>
            </>
          )}
        </button>

        {extractNotice[entry.id] && (
          <p className="text-[11px] font-medium text-emerald-700">{extractNotice[entry.id]}</p>
        )}

        {/* Editable Key Preview Grid (tap any Q to cycle A/B/C/D before checking) */}
        {(() => {
          const activeMap =
            entry.answerKey && Object.keys(entry.answerKey).length > 0
              ? entry.answerKey
              : parseTypedKeyMap(entry.text);
          const pairs = sortedKeyEntries(activeMap);
          return (
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700">
                  Verified Answer Key Preview ({pairs.length} MCQs)
                </span>
                <button
                  type="button"
                  onClick={() => addAnswerKeyQuestion(entry, isPlain)}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Q</span>
                </button>
              </div>
              {pairs.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  Tap &ldquo;Extract Answer Key (Ticks / Circles)&rdquo; above or type <span className="font-mono">1:A, 2:B</span> to verify each correct letter before grading.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {pairs.map(([qNum, letter]) => (
                    <button
                      key={qNum}
                      type="button"
                      onClick={() => cycleAnswerOption(entry, qNum, isPlain)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 font-mono text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                      title={`Click to change Q${qNum} answer (cycles A → B → C → D)`}
                    >
                      <span className="text-slate-600 font-semibold">Q{qNum}:</span>
                      <span>[{letter}]</span>
                    </button>
                  ))}
                </div>
              )}
              {pairs.length > 0 && (
                <p className="text-[10px] text-slate-400">
                  Tap any box to cycle A / B / C / D. Student bubbles will be scanned blind and graded in code against this exact key.
                </p>
              )}
            </div>
          );
        })()}
      </div>
    );
  };

  const fallbackPlainEntry: SolvedMcqKey = plainKey || {
    id: plainTargetId,
    paperCode: '',
    label: 'Default Plain-Paper MCQ Key',
    images: [],
    text: '',
    marksPerMcq: 1,
    addedAt: new Date().toISOString(),
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Solved MCQ Sheets / Answer Keys
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Upload multiple solved MCQ keys mapped to 4-digit Paper Codes for Board E-Sheets, or one standard MCQ key for Plain Paper tests.
            </p>
          </div>
        </div>
        {mcqKeys.length > 0 && (
          <span className="shrink-0 self-start rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
            {mcqKeys.length} Key{mcqKeys.length > 1 ? 's' : ''} Saved
          </span>
        )}
      </div>

      {/* Mode Switch */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
        <button
          type="button"
          onClick={() => {
            setMode('e-sheet');
            setError(null);
          }}
          className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
            mode === 'e-sheet'
              ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold">Board E-Sheet Keys (4-Digit Codes)</span>
            {codedKeys.length > 0 && (
              <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                ({codedKeys.length})
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            e.g. Code 1978, 8938 — matched to Page 2 bubble sheet
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('plain');
            setError(null);
          }}
          className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
            mode === 'plain'
              ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold">Single Standard MCQ Key (Plain Paper)</span>
            {plainKey && (
              <span className="font-mono text-[11px] font-semibold text-emerald-700">
                (1)
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            No paper code required — grades ticked/circled MCQs
          </div>
        </button>
      </div>

      {mode === 'e-sheet' ? (
        <div className="space-y-4">
          {/* Add New 4-Digit Paper Code Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex-1">
              <label
                htmlFor="new-paper-code"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                4-Digit Paper Code
              </label>
              <input
                id="new-paper-code"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCodedKey();
                  }
                }}
                placeholder="e.g. 1978"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-semibold tracking-widest text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-normal focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />
            </div>
            <div className="w-full sm:w-28">
              <label
                htmlFor="new-marks-per-mcq"
                className="block text-[11px] font-semibold text-slate-700 mb-1"
              >
                Marks / MCQ
              </label>
              <input
                id="new-marks-per-mcq"
                type="number"
                min={0.5}
                step={0.5}
                value={newMarksPerMcq}
                onChange={(e) => setNewMarksPerMcq(Math.max(0.5, Number(e.target.value) || 1))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleAddCodedKey}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer min-h-[38px]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Code Key</span>
            </button>
          </div>

          {error && (
            <p className="text-xs font-medium text-red-600">{error}</p>
          )}

          {codedKeys.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/40 py-6 px-4 text-center text-xs text-slate-500">
              No 4-digit Paper Code keys added yet. Enter a code like <strong className="font-mono text-slate-700">1978</strong> or <strong className="font-mono text-slate-700">8938</strong> above and click &ldquo;Add Code Key&rdquo; to upload its solved MCQ sheet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {codedKeys.map((entry) => renderKeyCard(entry, false))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {error && <p className="text-xs font-medium text-red-600">{error}</p>}
          {renderKeyCard(fallbackPlainEntry, true)}
        </div>
      )}

      {cameraTargetId && (
        <SmartCameraScanner
          mode="batch"
          title={
            activeCameraEntry?.paperCode
              ? `Scan MCQ Key — Code ${activeCameraEntry.paperCode}`
              : 'Scan Solved MCQ Key'
          }
          initialCount={activeCameraEntry?.images.length || 0}
          onCapture={(res) => handleCameraCapture(res)}
          onClose={() => setCameraTargetId(null)}
        />
      )}
    </section>
  );
};
