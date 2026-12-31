import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import path from 'path';
import fs from 'fs';
import {createHash} from 'crypto';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Current free-tier priority order on the v1beta generateContent endpoint
const PREFERRED_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3-flash-preview',
] as const;

// Exclude specialized non-text/multimodal-grading models and retired legacy models
const EXCLUDED_MODEL_PATTERNS = [
  'gemini-1.5',
  'gemini-2.0',
  'gemini-2.5',
  'tts',
  'image',
  'imagen',
  'veo',
  'lyria',
  'embedding',
  'embed',
  'transcribe',
  'live',
  'audio',
  'robotics',
  'computer-use',
  'omni',
  'genie',
  'decision',
  'aqa',
  'bisect',
  'nano-banana',
  'deep-research',
  'learnlm',
];

type GeminiPart =
  | {text: string}
  | {inline_data: {mime_type: string; data: string}};

// Cache verified working model per SHA-256(apiKey) so we never store raw keys in memory
const workingModelCache = new Map<string, string>();
const discoveredListCache = new Map<string, {models: string[]; expiresAt: number}>();
const DISCOVERY_TTL_MS = 10 * 60 * 1000;

function keyFingerprint(apiKey: string): string {
  return createHash('sha256').update(apiKey).digest('hex').slice(0, 24);
}

function cleanApiKey(raw: string | undefined): string {
  if (!raw) return '';
  // Remove ALL whitespace, zero-width chars, newlines, and accidental surrounding quotes
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

function extractApiKey(req: Request): string {
  const cleaned = cleanApiKey(req.header('x-gemini-api-key'));
  return cleaned.length >= 10 ? cleaned : '';
}

function normalizeModelName(name: string): string {
  return name.trim().replace(/^models\//, '');
}

function isLegacyOrExcluded(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  if (!lower.startsWith('gemini-')) return true;
  return EXCLUDED_MODEL_PATTERNS.some((pat) => lower.includes(pat));
}

function extractPreferredModel(req: Request): string {
  const raw = req.header('x-gemini-model');
  if (!raw) return '';
  const cleaned = normalizeModelName(raw);
  if (!cleaned || isLegacyOrExcluded(cleaned)) return '';
  return cleaned;
}

interface GeminiModelListItem {
  name?: string;
  supportedGenerationMethods?: string[];
}

interface GeminiRestResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    code?: number;
    status?: string;
    message?: string;
  };
}

class GeminiHttpError extends Error {
  status: number;
  apiStatus: string;
  constructor(status: number, message: string, apiStatus = '') {
    super(message);
    this.status = status;
    this.apiStatus = apiStatus;
  }
}

/**
 * Queries GET /v1beta/models to auto-detect which generateContent models are
 * actually enabled for this specific user's API key.
 */
async function fetchAvailableGenerateModels(apiKey: string, forceRefresh = false): Promise<string[]> {
  const fp = keyFingerprint(apiKey);
  const cached = discoveredListCache.get(fp);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return cached.models;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
    const res = await fetch(url, {
      method: 'GET',
      headers: {'User-Agent': 'aistudio-build'},
      signal: controller.signal,
    });
    if (!res.ok) {
      return [];
    }
    const payload = (await res.json()) as {models?: GeminiModelListItem[]};
    const rawModels = Array.isArray(payload.models) ? payload.models : [];
    const eligible = rawModels
      .filter(
        (m) =>
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent'),
      )
      .map((m) => normalizeModelName(m.name || ''))
      .filter((name) => name && !isLegacyOrExcluded(name));

    const unique = Array.from(new Set(eligible));
    discoveredListCache.set(fp, {models: unique, expiresAt: Date.now() + DISCOVERY_TTL_MS});
    return unique;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function rankModels(available: string[], clientSavedModel: string, cachedServerModel: string): string[] {
  const ordered: string[] = [];
  const pushUnique = (name: string) => {
    const clean = normalizeModelName(name);
    if (!clean || isLegacyOrExcluded(clean)) return;
    if (!ordered.includes(clean)) ordered.push(clean);
  };

  const hasLiveList = available.length > 0;
  const availableSet = new Set(available);

  // 1. Previously verified working model first
  for (const saved of [cachedServerModel, clientSavedModel]) {
    if (saved && (!hasLiveList || availableSet.has(saved))) {
      pushUnique(saved);
    }
  }

  // 2. Priority free-tier candidates in exact requested order
  if (hasLiveList) {
    for (const pref of PREFERRED_MODELS) {
      if (availableSet.has(pref)) pushUnique(pref);
    }
    // 3. Other fast flash/lite/helium/hydrogen models exposed by this API key
    const fastOthers = available.filter(
      (m) =>
        m.includes('flash') ||
        m.includes('lite') ||
        m.includes('helium') ||
        m.includes('hydrogen'),
    );
    fastOthers.forEach(pushUnique);
    // 4. Any remaining compatible gemini-* generateContent models
    available.forEach(pushUnique);
  }

  // 5. Fallback priority order if /v1beta/models listing was unreachable
  for (const pref of PREFERRED_MODELS) {
    pushUnique(pref);
  }

  return ordered;
}

function isInvalidApiKeyMessage(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('api key expired')
  );
}

/**
 * Calls the standard v1beta generateContent REST endpoint with ONLY
 * { contents: [{ parts: [...] }] } — no thinkingConfig, no generationConfig,
 * no unsupported fields that can cause 400 INVALID_ARGUMENT across models.
 */
async function callGeminiStandardRest(
  apiKey: string,
  model: string,
  parts: GeminiPart[],
): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'aistudio-build',
    },
    body: JSON.stringify({
      contents: [
        {
          parts,
        },
      ],
    }),
  });

  const data = (await res.json().catch(() => ({}))) as GeminiRestResponse;
  if (!res.ok) {
    const errMsg = data?.error?.message || `HTTP ${res.status}`;
    const apiStatus = data?.error?.status || '';
    throw new GeminiHttpError(res.status, errMsg, apiStatus);
  }

  const textParts = data?.candidates?.[0]?.content?.parts || [];
  const combined = textParts
    .map((p) => (typeof p?.text === 'string' ? p.text : ''))
    .join('')
    .trim();

  return combined;
}

async function generateWithAutoDetect(
  apiKey: string,
  preferredModelFromClient: string,
  parts: GeminiPart[],
): Promise<{text: string; modelUsed: string}> {
  const fp = keyFingerprint(apiKey);
  const cachedServerModel = workingModelCache.get(fp) || '';

  const available = await fetchAvailableGenerateModels(apiKey, false);
  let candidates = rankModels(available, preferredModelFromClient, cachedServerModel);

  const tried = new Set<string>();
  let lastError: unknown;

  const tryList = async (list: string[]): Promise<{text: string; modelUsed: string} | null> => {
    for (const model of list) {
      if (tried.has(model)) continue;
      tried.add(model);

      try {
        const text = await callGeminiStandardRest(apiKey, model, parts);
        workingModelCache.set(fp, model);
        return {text, modelUsed: model};
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const status = err instanceof GeminiHttpError ? err.status : 500;

        // Invalid API key — fail immediately with clear message
        if (isInvalidApiKeyMessage(msg)) {
          throw err;
        }

        // Clear stale cached model if this one failed
        if (workingModelCache.get(fp) === model) {
          workingModelCache.delete(fp);
        }

        // Try next available model on 404, 403, 429, 503, or model-level 400
        if (status === 404 || status === 403 || status === 429 || status === 503 || status === 400) {
          continue;
        }

        throw err;
      }
    }
    return null;
  };

  const first = await tryList(candidates);
  if (first) return first;

  // One final refresh of /v1beta/models in case cached list was stale
  workingModelCache.delete(fp);
  const freshList = await fetchAvailableGenerateModels(apiKey, true);
  candidates = rankModels(freshList, '', '');
  const second = await tryList(candidates);
  if (second) return second;

  throw lastError || new Error('No compatible Gemini generateContent model found for this API key.');
}

function parseDataUrl(dataUrl: string): {mimeType: string; data: string} | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return {mimeType: match[1], data: match[2]};
}

function formatGeminiError(err: unknown): {status: number; message: string} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const statusHint = err instanceof GeminiHttpError ? err.status : 0;

  if (isInvalidApiKeyMessage(raw)) {
    return {status: 400, message: 'Invalid Gemini API key. Please check for extra spaces and copy a valid key from Google AI Studio.'};
  }
  if (statusHint === 403 || lower.includes('permission_denied')) {
    return {status: 403, message: 'API key does not have permission for available Gemini models. Verify your key at Google AI Studio.'};
  }
  if (statusHint === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {status: 429, message: 'API quota reached (429) on available models. Wait a moment or use a key with free quota.'};
  }
  if (statusHint === 404 || lower.includes('not_found') || lower.includes('not found')) {
    return {status: 404, message: 'No compatible Gemini generateContent model was found for this API key on v1beta.'};
  }
  if (lower.includes('fetch failed') || lower.includes('enotfound') || lower.includes('network')) {
    return {status: 503, message: 'Network error reaching Gemini API. Check your internet connection.'};
  }
  return {status: statusHint >= 400 && statusHint < 600 ? statusHint : 500, message: raw.slice(0, 260) || 'Gemini API request failed.'};
}

function safeJsonParse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  const trimmed = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Extract the outermost JSON object block if model added brief wrapper text
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '100mb'}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({status: 'ok'});
  });

  // 1. Test BYOK Gemini API Key (simple "Hi" using standard { contents: [{ parts: [...] }] })
  app.post('/api/gemini/test-key', async (req: Request, res: Response) => {
    const apiKey = extractApiKey(req);
    if (!apiKey) {
      res.status(400).json({ok: false, error: 'Please paste your Gemini API key first.'});
      return;
    }

    try {
      const preferredModel = extractPreferredModel(req);
      const {text, modelUsed} = await generateWithAutoDetect(apiKey, preferredModel, [
        {text: 'Hi'},
      ]);
      res.json({
        ok: true,
        model: modelUsed,
        reply: (text || 'OK').slice(0, 32),
        message: `Connected via ${modelUsed}`,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ok: false, error: formatted.message});
    }
  });

  // 2. Fast Question Paper Setup Extraction (3–4 seconds, zero solving)
  app.post('/api/gemini/extract-questions', async (req: Request, res: Response) => {
    const apiKey = extractApiKey(req);
    if (!apiKey) {
      res.status(401).json({error: 'Gemini API key is missing. Open API Settings to add your key.'});
      return;
    }

    const body = req.body as {
      subject?: string;
      text?: string;
      images?: string[];
    };

    const subject = typeof body.subject === 'string' && body.subject.trim() ? body.subject.trim() : 'General';
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const rawImages = Array.isArray(body.images) ? body.images.slice(0, 12) : [];

    const imageParts: GeminiPart[] = [];
    for (const img of rawImages) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        imageParts.push({
          inline_data: {
            mime_type: parsed.mimeType,
            data: parsed.data,
          },
        });
      }
    }

    if (!rawText && imageParts.length === 0) {
      res.status(400).json({error: 'Please upload a question paper image, take a photo, or paste the question text.'});
      return;
    }

    const prompt = [
      'Read the question paper quickly to identify question numbers, max marks, and what is being asked.',
      'DO NOT solve the questions, DO NOT rewrite the full questions, DO NOT write answers or corrections.',
      'Automatically detect whether the paper medium is Urdu or English.',
      'Keep every summary focus phrase under 12 words.',
      `Subject: ${subject}.`,
      'Reply ONLY with valid raw JSON matching this exact structure (no markdown fences, no commentary):',
      '{"detectedMedium":"English","paperTitle":"Paper Title","totalMarks":25,"questions":[{"questionNumber":"Q1","maxMarks":5,"focus":"Short rubric cue"}]}',
      ...(rawText ? [`Question Paper Text:\n${rawText.slice(0, 15000)}`] : []),
    ].join('\n');

    const parts: GeminiPart[] = [{text: prompt}, ...imageParts];

    try {
      const preferredModel = extractPreferredModel(req);
      const started = Date.now();
      const {text, modelUsed} = await generateWithAutoDetect(apiKey, preferredModel, parts);
      const elapsedMs = Date.now() - started;

      const parsed = safeJsonParse<{
        detectedMedium?: string;
        totalMarks?: number;
        paperTitle?: string;
        questions?: Array<{questionNumber: string; maxMarks: number; focus: string}>;
      }>(text, {});

      const questions = Array.isArray(parsed.questions)
        ? parsed.questions
            .filter((q) => q && typeof q.questionNumber === 'string')
            .map((q) => ({
              questionNumber: String(q.questionNumber).trim(),
              maxMarks: Number.isFinite(Number(q.maxMarks)) && Number(q.maxMarks) > 0 ? Number(q.maxMarks) : 1,
              focus: String(q.focus || '').trim().slice(0, 120),
            }))
        : [];

      const computedTotal =
        questions.reduce((sum, q) => sum + q.maxMarks, 0) ||
        (Number.isFinite(Number(parsed.totalMarks)) ? Number(parsed.totalMarks) : 0);

      res.json({
        detectedMedium: String(parsed.detectedMedium || '').toLowerCase() === 'urdu' ? 'Urdu' : 'English',
        paperTitle: typeof parsed.paperTitle === 'string' && parsed.paperTitle.trim()
          ? parsed.paperTitle.trim().slice(0, 100)
          : `${subject} Paper`,
        totalMarks: computedTotal,
        questions,
        elapsedMs,
        modelUsed,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({error: formatted.message});
    }
  });

  // 2b. Phase 1: Solved MCQ Key Extraction (Ticks & Circles ONLY)
  app.post('/api/gemini/extract-mcq-key', async (req: Request, res: Response) => {
    const apiKey = extractApiKey(req);
    if (!apiKey) {
      res.status(401).json({error: 'Gemini API key is missing. Open API Settings to add your key.'});
      return;
    }

    const body = req.body as {
      paperCode?: string;
      text?: string;
      images?: string[];
    };

    const rawText = typeof body.text === 'string' ? body.text.trim().slice(0, 8000) : '';
    const rawImages = Array.isArray(body.images) ? body.images : [];
    const imageParts: GeminiPart[] = [];
    for (const img of rawImages) {
      const parsed = parseDataUrl(img);
      if (parsed) {
        imageParts.push({
          inline_data: {
            mime_type: parsed.mimeType,
            data: parsed.data,
          },
        });
      }
    }

    if (!rawText && imageParts.length === 0) {
      res.status(400).json({error: 'Upload a solved MCQ sheet image or type the key first.'});
      return;
    }

    const prompt = [
      'You are reading a teacher Solved MCQ Answer Key.',
      'STRICT TASK: Inspect ONLY tick marks (✓), checkmarks, underlined letters, or circled option letters (A, B, C, D) next to each question number.',
      'DO NOT solve the questions yourself. DO NOT guess answers based on subject knowledge.',
      'Read the EXACT option letter (A, B, C, or D) that is ticked or circled on the sheet for each question number.',
      'Reply ONLY with valid raw JSON matching this exact structure (no markdown fences, no commentary):',
      '{"answerKey":{"1":"A","2":"B","3":"C","4":"D"}}',
      ...(rawText ? [`Optional Teacher Key Text:\n${rawText}`] : []),
    ].join('\n');

    const parts: GeminiPart[] = [{text: prompt}, ...imageParts];
    try {
      const preferredModel = extractPreferredModel(req);
      const {text, modelUsed} = await generateWithAutoDetect(apiKey, preferredModel, parts);
      const parsed = safeJsonParse<{answerKey?: Record<string, unknown>}>(text, {});
      const cleanMap: Record<string, string> = {};
      if (parsed.answerKey && typeof parsed.answerKey === 'object') {
        for (const [rawQ, rawVal] of Object.entries(parsed.answerKey)) {
          const qNum = String(rawQ).replace(/\D/g, '');
          const letter = String(rawVal || '').trim().toUpperCase().charAt(0);
          if (qNum && (letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D')) {
            cleanMap[String(Number(qNum))] = letter;
          }
        }
      }
      // Also merge explicit typed key entries if present
      if (rawText) {
        const regex = /(\d+)\s*[:.\-=\s]\s*\(?([A-Da-d])\)?(?![A-Za-z])/g;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(rawText)) !== null) {
          if (!cleanMap[String(Number(m[1]))]) {
            cleanMap[String(Number(m[1]))] = m[2].toUpperCase();
          }
        }
      }
      res.json({answerKey: cleanMap, modelUsed});
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({error: formatted.message});
    }
  });

  // 3. Rapid Auto-Grouping & Concise Sheet Checking (Two-Phase Blind Bubble Scan + Deterministic JS Grading)
  app.post('/api/gemini/check-sheets', async (req: Request, res: Response) => {
    const apiKey = extractApiKey(req);
    if (!apiKey) {
      res.status(401).json({error: 'Gemini API key is missing. Open API Settings to add your key.'});
      return;
    }

    const body = req.body as {
      subject?: string;
      detectedMedium?: string;
      checkingMode?: 'strict' | 'fair';
      questionPaper?: {
        totalMarks?: number;
        questions?: Array<{questionNumber: string; maxMarks: number; focus: string}>;
      };
      mcqKeys?: Array<{
        paperCode?: string;
        marksPerMcq?: number;
        text?: string;
        images?: string[];
        answerKey?: Record<string, string>;
      }>;
      sheets?: Array<{sheetNumber: number; image: string}>;
    };

    const subject = typeof body.subject === 'string' && body.subject.trim() ? body.subject.trim() : 'General';
    const checkingMode = body.checkingMode === 'strict' ? 'strict' : 'fair';
    const mediumHint = body.detectedMedium === 'Urdu' ? 'Urdu' : body.detectedMedium === 'English' ? 'English' : 'Auto';
    const questionList = Array.isArray(body.questionPaper?.questions) ? body.questionPaper.questions : [];
    const sheetsInput = Array.isArray(body.sheets) ? body.sheets : [];
    const rawMcqKeys = Array.isArray(body.mcqKeys) ? body.mcqKeys.slice(0, 12) : [];

    if (sheetsInput.length === 0) {
      res.status(400).json({error: 'Please capture or upload at least one student answer sheet.'});
      return;
    }

    const parseKeyText = (raw: string): Record<string, string> => {
      const map: Record<string, string> = {};
      const regex = /(\d+)\s*[:.\-=\s]\s*\(?([A-Da-d])\)?(?![A-Za-z])/g;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(raw)) !== null) {
        map[String(Number(m[1]))] = m[2].toUpperCase();
      }
      return map;
    };

    const validMcqKeys = rawMcqKeys
      .map((k) => {
        const textStr = typeof k?.text === 'string' ? k.text.trim().slice(0, 6000) : '';
        const providedMap: Record<string, string> = {};
        if (k?.answerKey && typeof k.answerKey === 'object') {
          for (const [rq, rv] of Object.entries(k.answerKey)) {
            const qNum = String(rq).replace(/\D/g, '');
            const letter = String(rv || '').trim().toUpperCase().charAt(0);
            if (qNum && (letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D')) {
              providedMap[String(Number(qNum))] = letter;
            }
          }
        }
        const mergedMap = Object.keys(providedMap).length > 0 ? providedMap : parseKeyText(textStr);
        return {
          paperCode: String(k?.paperCode || '').replace(/\D/g, '').slice(0, 4),
          marksPerMcq: Math.max(0.5, Number(k?.marksPerMcq) || 1),
          text: textStr,
          images: Array.isArray(k?.images) ? k.images : [],
          answerKey: mergedMap,
          hasVerifiedMap: Object.keys(mergedMap).length > 0,
        };
      })
      .filter((k) => k.text.length > 0 || k.images.length > 0 || k.hasVerifiedMap);

    // Phase 2 strict rule: if verified answerKey maps exist, DO NOT send the answer keys to Gemini!
    const useBlindBubbleMode = validMcqKeys.some((k) => k.hasVerifiedMap);

    const rubricLines = questionList.length
      ? questionList.map((q) => `- ${q.questionNumber} (${q.maxMarks} marks): ${q.focus}`).join('\n')
      : 'No separate subjective question paper provided. Infer attempted question numbers and reasonable max marks directly from the student sheets.';

    const modeRule =
      checkingMode === 'strict'
        ? 'STRICT CHECKING MODE: Enforce exact keywords, strict spelling/grammar, required formulas/units, and step-by-step marking. Deduct marks for missing steps, spelling errors, or vague phrasing.'
        : 'NORMAL / FAIR NOTES CHECKING MODE: Use lenient concept-based marking suitable for class tests and fair notes. Award credit when the core concept is understood; ignore minor spelling variations.';

    const headerPrompt = [
      'You are an ultra-fast, accurate school exam checker for Al-Ham Nibras.',
      modeRule,
      'AUTO-DETECT SHEET FORMAT FOR EACH STUDENT (Case A vs Case B):',
      '',
      'CASE A — BOARD E-SHEET (OMR Bubble Sheet detected):',
      '- Page 1 (Front Cover): Read ONLY the Student Name and Roll No located at the very bottom of the first page. COMPLETELY IGNORE all other text, instructions, signatures, or boxes on Page 1.',
      '- Page 2 (Bubble Sheet): Detect the 4-digit Paper Code (from filled digit bubbles 0-9 or written/printed digits, e.g., 1978 or 8938) AND perform a STRICT BLIND BUBBLE SCAN for every MCQ row.',
      '- BLIND BUBBLE SCAN RULE (DO NOT GRADE MCQs): For each question row (1, 2, 3...), inspect the (A) (B) (C) (D) bubbles side by side, compare ink/pencil darkness, and return ONLY:',
      '  * The single darkest filled bubble letter: "A", "B", "C", or "D"',
      '  * OR "DOUBLE" if 2 or more bubbles are filled, crossed out, or overwritten',
      '  * OR "BLANK" if no bubble is filled.',
      '- Do NOT guess right/wrong. Report ONLY what the student actually darkened!',
      '- UNLIMITED PAGES (Page 3, 4, 5, 6, ... ALL remaining attached pages): Do NOT limit a Board E-Sheet submission to 3 pages. After reading Page 1 (Name/Roll No) and Page 2 (Paper Code + MCQ bubbles), automatically inspect and grade EVERY remaining attached page belonging to this student (Page 3, 4, 5, up to however many pages were submitted) as subjective answers. Detect any filled Question Number bubbles (e.g., Q1, Q2, Part i, ii) on each page to map every written answer to the Subjective Question Paper, and include ALL of the student page numbers in sheetNumbers.',
      '- Set sheetFormat to "e-sheet" and paperCode to the detected 4-digit string (e.g., "1978").',
      '',
      'CASE B — PLAIN PAPER / SADI SHEET (No OMR Bubble Sheet):',
      '- Do NOT look for a Paper Code. Set sheetFormat to "plain" and paperCode to "".',
      '- Look at the FIRST attached page of the student submission and extract the Student Name (and Roll No if present) written on it.',
      '- For any ticked/circled MCQ answers, return ONLY the student marked letter ("A"|"B"|"C"|"D"|"DOUBLE"|"BLANK") in studentBubbles. If no MCQs exist, return studentBubbles: {}.',
      '- Grade ALL remaining attached subjective pages against the Subjective Question Paper.',
      '',
      'MULTIPLE STUDENT GROUPING RULE:',
      '- Inspect sheets IN ORDER. Group consecutive pages belonging to the same student (e.g., Board E-Sheet cover + bubble sheet + ALL subjective pages belonging to that student). Start a new student group whenever a new front cover or new student name appears.',
      '- If no name is legible on the first student submission, label "Unknown Student 1".',
      '',
      'STRICT CONCISE GRADING RULE (NO REWRITING):',
      '- NEVER rewrite the full question text or the student written answer.',
      '- For each subjective question in subjectiveQuestions, output questionNumber, marksAwarded, maxMarks, and remarks (strictly 2-3 short lines stating the exact mistake, missing keyword, or incomplete step and why marks were deducted; or 1 short line confirming accuracy for full marks).',
      'Write subjective remarks in the detected medium (Urdu if Urdu paper/sheets, English if English paper/sheets).',
      `Subject: ${subject} | Medium hint: ${mediumHint} | Mode: ${checkingMode === 'strict' ? 'Strict' : 'Fair Notes'} | Total Sheets: ${sheetsInput.length}`,
      `Subjective Question Paper Rubric:\n${rubricLines}`,
      'Reply ONLY with valid raw JSON matching this exact structure (no markdown fences, no commentary):',
      useBlindBubbleMode
        ? '{"detectedMedium":"English","students":[{"studentName":"Name","rollNumber":"123","sheetNumbers":[1,2,3,4,5],"sheetFormat":"e-sheet","paperCode":"1978","studentBubbles":{"1":"A","2":"D","3":"DOUBLE","4":"BLANK"},"subjectiveQuestions":[{"questionNumber":"Q2(i)","marksAwarded":1,"maxMarks":2,"remarks":"Missing unit/keyword; 1 mark deducted."}]}]}'
        : '{"detectedMedium":"English","students":[{"studentName":"Name","rollNumber":"123","sheetNumbers":[1,2,3,4,5],"sheetFormat":"e-sheet","paperCode":"1978","studentBubbles":{"1":"A","2":"D"},"mcqDetails":[{"questionNumber":"1","studentOption":"A","correctOption":"A","status":"Correct","marksAwarded":1,"maxMarks":1,"reason":"Correct option selected."}],"subjectiveQuestions":[{"questionNumber":"Q2(i)","marksAwarded":1,"maxMarks":2,"remarks":"Missing unit/keyword; 1 mark deducted."}]}]}',
    ].join('\n');

    const parts: GeminiPart[] = [{text: headerPrompt}];

    // Only attach raw Solved MCQ images if NO verified answerKey map exists yet (fallback)
    if (!useBlindBubbleMode && validMcqKeys.length > 0) {
      parts.push({text: '=== TEACHER SOLVED MCQ ANSWER KEYS (FALLBACK) ==='});
      for (const key of validMcqKeys) {
        const keyHeader = key.paperCode
          ? `--- SOLVED MCQ KEY FOR PAPER CODE: ${key.paperCode} (${key.marksPerMcq} mark per MCQ) ---`
          : `--- DEFAULT / PLAIN-PAPER SOLVED MCQ KEY (NO PAPER CODE, ${key.marksPerMcq} mark per MCQ) ---`;
        parts.push({text: keyHeader});
        if (key.text) parts.push({text: `Key text:\n${key.text}`});
        for (const img of key.images) {
          const parsed = parseDataUrl(img);
          if (!parsed) continue;
          parts.push({inline_data: {mime_type: parsed.mimeType, data: parsed.data}});
        }
      }
      parts.push({text: '=== END OF SOLVED MCQ KEYS ==='});
    }

    parts.push({text: '=== STUDENT ANSWER SHEETS (INSPECT IN EXACT ORDER) ==='});
    let validSheetCount = 0;
    for (let i = 0; i < sheetsInput.length; i++) {
      const sheet = sheetsInput[i];
      const parsed = parseDataUrl(sheet.image);
      if (!parsed) continue;
      validSheetCount++;
      parts.push({text: `--- SHEET ${sheet.sheetNumber || validSheetCount} ---`});
      parts.push({
        inline_data: {
          mime_type: parsed.mimeType,
          data: parsed.data,
        },
      });
    }

    if (validSheetCount === 0) {
      res.status(400).json({error: 'No valid sheet images were received. Please re-upload or scan again.'});
      return;
    }

    try {
      const preferredModel = extractPreferredModel(req);
      const started = Date.now();
      const {text, modelUsed} = await generateWithAutoDetect(apiKey, preferredModel, parts);
      const elapsedMs = Date.now() - started;

      const parsed = safeJsonParse<{
        detectedMedium?: string;
        students?: Array<{
          studentName?: string;
          rollNumber?: string;
          sheetNumbers?: number[];
          sheetFormat?: string;
          paperCode?: string;
          totalAwarded?: number;
          totalMax?: number;
          studentBubbles?: Record<string, string>;
          mcqDetails?: Array<{
            questionNumber?: string;
            studentOption?: string;
            correctOption?: string;
            status?: string;
            marksAwarded?: number;
            maxMarks?: number;
            reason?: string;
          }>;
          subjectiveQuestions?: Array<{
            questionNumber?: string;
            marksAwarded?: number;
            maxMarks?: number;
            remarks?: string;
          }>;
          questions?: Array<{
            questionNumber?: string;
            marksAwarded?: number;
            maxMarks?: number;
            remarks?: string;
          }>;
        }>;
      }>(text, {});

      const paperTotalMax = Number(body.questionPaper?.totalMarks) || 0;
      const round1 = (n: number) => Math.round(n * 10) / 10;

      const normalizeMcqStatus = (
        rawStatus: string,
      ): 'Correct' | 'Wrong' | 'Double Marked / Invalid' | 'Unattempted' => {
        const s = rawStatus.toLowerCase();
        if (s.includes('double') || s.includes('invalid') || s.includes('cut') || s.includes('overwrit')) {
          return 'Double Marked / Invalid';
        }
        if (s.includes('unattempt') || s.includes('blank') || s.includes('not attempt') || s.includes('skip')) {
          return 'Unattempted';
        }
        if (s.includes('correct') && !s.includes('incorrect')) {
          return 'Correct';
        }
        return 'Wrong';
      };

      const normalizeBubbleToken = (val: unknown): string => {
        const s = String(val || '').trim().toUpperCase();
        if (!s || s === 'BLANK' || s === 'NONE' || s === '-' || s === 'UNATTEMPTED') return 'BLANK';
        if (s.includes('DOUBLE') || s.includes('MULTI') || s.includes('CUT') || s.includes('OVER') || s.includes(',') || s.includes('/')) {
          return 'DOUBLE';
        }
        const letter = s.charAt(0);
        if (letter === 'A' || letter === 'B' || letter === 'C' || letter === 'D') return letter;
        return 'BLANK';
      };

      const students = Array.isArray(parsed.students)
        ? parsed.students.map((st, idx) => {
            const rawFormat = String(st.sheetFormat || '').toLowerCase();
            const isESheet = rawFormat.includes('e-sheet') || rawFormat.includes('esheet') || rawFormat.includes('omr') || rawFormat.includes('bubble');
            const sheetFormat: 'e-sheet' | 'plain' = isESheet ? 'e-sheet' : 'plain';
            const paperCode = isESheet
              ? String(st.paperCode || '').replace(/\D/g, '').slice(0, 4)
              : '';

            // Phase 3: Deterministic JavaScript code grading against the teacher's verified answerKey
            const matchedKey = isESheet
              ? validMcqKeys.find((k) => k.paperCode && k.paperCode === paperCode && k.hasVerifiedMap) ||
                validMcqKeys.find((k) => !k.paperCode && k.hasVerifiedMap)
              : validMcqKeys.find((k) => !k.paperCode && k.hasVerifiedMap) ||
                validMcqKeys.find((k) => k.hasVerifiedMap);

            let mcqDetails: Array<{
              questionNumber: string;
              studentOption: string;
              correctOption: string;
              status: 'Correct' | 'Wrong' | 'Double Marked / Invalid' | 'Unattempted';
              marksAwarded: number;
              maxMarks: number;
              reason: string;
            }> = [];

            if (matchedKey && matchedKey.hasVerifiedMap) {
              const bubbleMap: Record<string, string> = {};
              if (st.studentBubbles && typeof st.studentBubbles === 'object') {
                for (const [rq, rv] of Object.entries(st.studentBubbles)) {
                  const qNum = String(rq).replace(/\D/g, '');
                  if (qNum) bubbleMap[String(Number(qNum))] = normalizeBubbleToken(rv);
                }
              } else if (Array.isArray(st.mcqDetails)) {
                for (const m of st.mcqDetails) {
                  const qNum = String(m.questionNumber || '').replace(/\D/g, '');
                  if (qNum) bubbleMap[String(Number(qNum))] = normalizeBubbleToken(m.studentOption);
                }
              }

              const orderedQs = Object.keys(matchedKey.answerKey).sort((a, b) => Number(a) - Number(b));
              const marksEach = matchedKey.marksPerMcq;
              mcqDetails = orderedQs.map((qNum) => {
                const correctOption = matchedKey.answerKey[qNum];
                const studentBubble = bubbleMap[qNum] || 'BLANK';
                if (studentBubble === 'DOUBLE') {
                  return {
                    questionNumber: qNum,
                    studentOption: 'DOUBLE',
                    correctOption,
                    status: 'Double Marked / Invalid' as const,
                    marksAwarded: 0,
                    maxMarks: round1(marksEach),
                    reason: 'Double bubble filled / overwriting detected.',
                  };
                }
                if (studentBubble === 'BLANK') {
                  return {
                    questionNumber: qNum,
                    studentOption: '',
                    correctOption,
                    status: 'Unattempted' as const,
                    marksAwarded: 0,
                    maxMarks: round1(marksEach),
                    reason: 'No answer bubble/option marked.',
                  };
                }
                if (studentBubble === correctOption) {
                  return {
                    questionNumber: qNum,
                    studentOption: studentBubble,
                    correctOption,
                    status: 'Correct' as const,
                    marksAwarded: round1(marksEach),
                    maxMarks: round1(marksEach),
                    reason: 'Correct option selected.',
                  };
                }
                return {
                  questionNumber: qNum,
                  studentOption: studentBubble,
                  correctOption,
                  status: 'Wrong' as const,
                  marksAwarded: 0,
                  maxMarks: round1(marksEach),
                  reason: `Wrong MCQ option selected (marked ${studentBubble}, correct key is ${correctOption}).`,
                };
              });
            } else if (Array.isArray(st.mcqDetails)) {
              mcqDetails = st.mcqDetails.map((m, mIdx) => {
                const status = normalizeMcqStatus(String(m.status || ''));
                const maxM = Math.max(0.5, Number(m.maxMarks) || 1);
                const awd =
                  status === 'Correct'
                    ? Math.min(maxM, Math.max(0, Number(m.marksAwarded ?? maxM)))
                    : 0;
                const defaultReason =
                  status === 'Double Marked / Invalid'
                    ? 'Double bubble filled / overwriting detected.'
                    : status === 'Wrong'
                    ? 'Wrong MCQ option selected.'
                    : status === 'Unattempted'
                    ? 'No answer bubble/option marked.'
                    : 'Correct option selected.';
                return {
                  questionNumber: String(m.questionNumber || `${mIdx + 1}`).trim(),
                  studentOption: String(m.studentOption || '').trim().slice(0, 40),
                  correctOption: String(m.correctOption || '').trim().slice(0, 20),
                  status,
                  marksAwarded: round1(awd),
                  maxMarks: round1(maxM),
                  reason: String(m.reason || defaultReason).trim().slice(0, 240),
                };
              });
            }

            const rawSubj = Array.isArray(st.subjectiveQuestions) && st.subjectiveQuestions.length > 0
              ? st.subjectiveQuestions
              : Array.isArray(st.questions)
              ? st.questions
              : [];

            const subjectiveQuestions = rawSubj.map((q, qIdx) => {
              const maxM = Math.max(0.5, Number(q.maxMarks) || 1);
              const awd = Math.min(maxM, Math.max(0, Number(q.marksAwarded) || 0));
              return {
                questionNumber: String(q.questionNumber || `Q${qIdx + 1}`).trim(),
                marksAwarded: round1(awd),
                maxMarks: round1(maxM),
                remarks: String(q.remarks || '').trim().slice(0, 420),
                section: 'Subjective' as const,
              };
            });

            const mcqAwarded = round1(mcqDetails.reduce((s, m) => s + m.marksAwarded, 0));
            const mcqMax = round1(mcqDetails.reduce((s, m) => s + m.maxMarks, 0));
            const subjectiveAwarded = round1(subjectiveQuestions.reduce((s, q) => s + q.marksAwarded, 0));
            const subjectiveMax = round1(subjectiveQuestions.reduce((s, q) => s + q.maxMarks, 0));

            const combinedQuestions = [
              ...mcqDetails.map((m) => ({
                questionNumber: `MCQ ${m.questionNumber}`,
                marksAwarded: m.marksAwarded,
                maxMarks: m.maxMarks,
                remarks: m.reason,
                section: 'MCQ' as const,
                status: m.status,
              })),
              ...subjectiveQuestions,
            ];

            const sumMax = round1(mcqMax + subjectiveMax);
            const sumAwarded = round1(mcqAwarded + subjectiveAwarded);
            const totalMax = sumMax > 0 ? sumMax : paperTotalMax || Number(st.totalMax) || 100;
            const totalAwarded = Math.min(totalMax, Math.max(0, sumMax > 0 ? sumAwarded : Number(st.totalAwarded) || 0));
            const percentage = totalMax > 0 ? round1((totalAwarded / totalMax) * 100) : 0;

            return {
              studentName: String(st.studentName || `Student ${idx + 1}`).trim(),
              rollNumber: String(st.rollNumber || '').trim(),
              sheetNumbers: Array.isArray(st.sheetNumbers) ? st.sheetNumbers.map(Number).filter(Number.isFinite) : [],
              sheetFormat,
              paperCode,
              mcqAwarded,
              mcqMax,
              subjectiveAwarded,
              subjectiveMax,
              mcqDetails,
              subjectiveQuestions,
              totalAwarded: round1(totalAwarded),
              totalMax: round1(totalMax),
              percentage,
              questions: combinedQuestions.length > 0 ? combinedQuestions : subjectiveQuestions,
            };
          })
        : [];

      res.json({
        detectedMedium:
          String(parsed.detectedMedium || '').toLowerCase() === 'urdu'
            ? 'Urdu'
            : mediumHint === 'Urdu'
            ? 'Urdu'
            : 'English',
        students,
        elapsedMs,
        modelUsed,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({error: formatted.message});
    }
  });

  if (!isProd) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Prevent Vite 8's dev client from opening an unreachable ws://...:24678
    // HMR socket behind the HTTPS preview proxy while keeping style injection
    // and import.meta.hot helpers working normally.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const {search, hash} = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Al-Ham Nibras server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
