import React, {useState} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  AlertCircle,
  Loader2,
  X,
} from 'lucide-react';
import {BrandLogo} from '@/src/components/BrandLogo';
import {loadGeminiApiKey, loadGeminiModel, saveGeminiApiKey, saveGeminiModel} from '@/src/lib/storage';
import {useOnlineStatus} from '@/src/hooks/useOnlineStatus';

interface ApiKeySetupProps {
  userId: string;
  userName: string;
  schoolName: string;
  onComplete: (savedKey: string, detectedModel?: string) => void;
  onCancel?: () => void;
  isModal?: boolean;
}

export const ApiKeySetup: React.FC<ApiKeySetupProps> = ({
  userId,
  userName,
  schoolName,
  onComplete,
  onCancel,
  isModal = false,
}) => {
  const isOnline = useOnlineStatus();
  const [apiKey, setApiKey] = useState(() => loadGeminiApiKey(userId));
  const [detectedModel, setDetectedModel] = useState(() => loadGeminiModel(userId));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ok: boolean; message: string} | null>(null);

  const cleanPastedKey = (raw: string) =>
    raw
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\s+/g, '')
      .replace(/^["'`]+|["'`]+$/g, '')
      .trim();

  const handleTest = async () => {
    const clean = cleanPastedKey(apiKey);
    if (!clean) {
      setTestResult({ok: false, message: 'Please paste your Gemini API key first.'});
      return;
    }
    if (!isOnline) {
      setTestResult({
        ok: false,
        message: 'Internet / Wi-Fi is offline. Connect to internet to test your API key.',
      });
      return;
    }

    setTesting(true);
    setTestResult(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-gemini-api-key': clean,
      };
      if (detectedModel && clean === loadGeminiApiKey(userId)) {
        headers['x-gemini-model'] = detectedModel;
      }
      const res = await fetch('/api/gemini/test-key', {
        method: 'POST',
        headers,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        model?: string;
        message?: string;
        error?: string;
      };
      if (res.ok && data.ok) {
        const modelName = data.model || '';
        if (modelName) {
          setDetectedModel(modelName);
          saveGeminiModel(userId, modelName);
        }
        setTestResult({
          ok: true,
          message: `API key verified & ready (${data.message || `Connected via ${modelName || 'Gemini'}`}).`,
        });
      } else {
        setTestResult({ok: false, message: data.error || 'Could not verify this API key.'});
      }
    } catch {
      setTestResult({ok: false, message: 'Network error while testing key. Check your internet connection.'});
    } finally {
      setTesting(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = cleanPastedKey(apiKey);
    if (!clean) {
      setTestResult({ok: false, message: 'Paste a valid Gemini API key before continuing.'});
      return;
    }
    saveGeminiApiKey(userId, clean);
    if (detectedModel) {
      saveGeminiModel(userId, detectedModel);
    }
    onComplete(clean, detectedModel || loadGeminiModel(userId));
  };

  const handleSkipOffline = () => {
    onComplete(loadGeminiApiKey(userId));
  };

  const card = (
    <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-2 shrink-0">
            <BrandLogo size={34} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Add Gemini API Key</h2>
            <p className="text-xs text-slate-500">
              {userName} · {schoolName}
            </p>
          </div>
        </div>
        {isModal && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Clear Urdu step-by-step guide */}
      <div
        dir="rtl"
        className="font-urdu mb-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-right text-slate-800"
      >
        <p className="text-sm font-bold text-emerald-900 mb-2">
          نیا پروجیکٹ بنا کر مفت Gemini API Key حاصل کرنے کا مکمل طریقہ:
        </p>
        <ol className="list-decimal list-inside space-y-1.5 text-[13.5px] leading-relaxed text-slate-700">
          <li>نیچے دیے گئے سبز بٹن &quot;Get Free API Key (Google AI Studio)&quot; پر کلک کریں۔</li>
          <li>اپنے Gmail اکاؤنٹ سے سائن ان کریں اور شرائط پر ٹک لگا کر Continue / I accept دبائیں۔</li>
          <li>صفحے کے اوپر دائیں جانب &quot;Create API key&quot; بٹن پر کلک کریں۔</li>
          <li>اگر &quot;Create a new project&quot; یا پروجیکٹ کا نام پوچھا جائے تو وہاں کوئی بھی سادہ نام لکھ دیں (مثلاً: My School App یا اپنا نام) اور &quot;Create project&quot; پر کلک کریں۔</li>
          <li>پروجیکٹ منتخب کرنے کے بعد نیچے نیلے بٹن &quot;Create API key in new project&quot; (یا Create key) پر کلک کریں اور 5 سیکنڈ انتظار کریں۔</li>
          <li>اسکرین پر AIza... سے شروع ہونے والی ایک لمبی Key ظاہر ہوگی—اس کے ساتھ بنے Copy آئیکن (یا Copy بٹن) پر کلک کر کے اسے کاپی کریں۔</li>
          <li>واپس اس ایپ پر آ کر نیچے &quot;Personal Gemini API Key&quot; والے باکس میں Key پیسٹ کریں، &quot;Test Key&quot; دبائیں اور پھر &quot;Save &amp; Continue&quot; پر کلک کریں۔</li>
        </ol>
        <p className="mt-2.5 text-xs text-emerald-800">
          نوٹ: آپ کی API Key صرف آپ کے اسی موبائل/لیپ ٹاپ براؤزر میں محفوظ رہتی ہے اور کسی کے ساتھ شیئر نہیں ہوتی۔
        </p>
      </div>

      {/* Direct clickable Google AI Studio API key link */}
      <a
        href="https://aistudio.google.com/app/apikey"
        target="_blank"
        rel="noopener noreferrer"
        className="mb-5 flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 py-2.5 px-4 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
      >
        <span>Get Free API Key (Google AI Studio)</span>
        <ExternalLink className="h-4 w-4" />
      </a>

      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label htmlFor="gemini-byok-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Personal Gemini API Key
          </label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              id="gemini-byok-input"
              type={showKey ? 'text' : 'password'}
              value={apiKey}
              onChange={(e) => {
                const next = e.target.value;
                setApiKey(next);
                setTestResult(null);
                if (next.trim() !== loadGeminiApiKey(userId)) {
                  setDetectedModel('');
                }
              }}
              placeholder="Paste your Gemini API key here"
              autoComplete="off"
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-10 py-2.5 font-mono text-xs sm:text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-100"
            />
            <button
              type="button"
              onClick={() => setShowKey((s) => !s)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label={showKey ? 'Hide key' : 'Show key'}
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {detectedModel && (
            <p className="mt-1.5 text-[11px] text-emerald-700">
              Auto-selected working model: <span className="font-mono font-semibold">{detectedModel}</span>
            </p>
          )}
        </div>

        {testResult && (
          <div
            className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              testResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            )}
            <span>{testResult.message}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => void handleTest()}
            disabled={testing}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white py-2.5 px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60 cursor-pointer min-h-[44px]"
          >
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span>{testing ? 'Testing...' : 'Test Key'}</span>
          </button>

          <button
            type="submit"
            className="flex-1 rounded-xl bg-emerald-600 py-2.5 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 cursor-pointer min-h-[44px]"
          >
            Save &amp; Continue
          </button>
        </div>

        {!isModal && !isOnline && (
          <button
            type="button"
            onClick={handleSkipOffline}
            className="w-full rounded-xl border border-dashed border-slate-300 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            Continue Offline to View Saved Results
          </button>
        )}
      </form>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
        {card}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col">
      <div className="w-full border-b border-emerald-100 bg-white py-1.5 px-4 text-center">
        <span className="text-[11px] font-medium tracking-wide text-emerald-800/85">
          Published by Hammad Saleem
        </span>
      </div>
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">{card}</main>
    </div>
  );
};
