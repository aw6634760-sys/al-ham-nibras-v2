import React, {useEffect, useRef, useState} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Landmark,
  LogOut,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import {BrandLogo} from '@/src/components/BrandLogo';
import {
  activateFreeTrial,
  fetchPaymentSettingsLive,
  getDeviceId,
  hasDeviceClaimedTrial,
  hasDeviceClaimedTrialLive,
  loadPaymentSettings,
  submitPaymentScreenshot,
} from '@/src/lib/storage';
import {compressImageFile} from '@/src/utils/imageCompressor';
import type {SessionInfo, SubscriptionInfo} from '@/src/types/app';

interface SubscriptionGateProps {
  session: SessionInfo;
  subscription: SubscriptionInfo;
  onActivated: (sub: SubscriptionInfo) => void;
  onLogout: () => void;
}

function buildWhatsAppUrl(rawNumber: string): string {
  const digits = rawNumber.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('92')) return `https://wa.me/${digits}`;
  if (digits.startsWith('0')) return `https://wa.me/92${digits.slice(1)}`;
  return `https://wa.me/92${digits}`;
}

export const SubscriptionGate: React.FC<SubscriptionGateProps> = ({
  session,
  subscription,
  onActivated,
  onLogout,
}) => {
  const deviceId = getDeviceId();
  const [paymentSettings, setPaymentSettings] = useState(() => loadPaymentSettings());
  const [deviceClaimed, setDeviceClaimed] = useState(() => hasDeviceClaimedTrial(deviceId));
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchPaymentSettingsLive(),
      hasDeviceClaimedTrialLive(deviceId),
    ]).then(([liveSettings, claimed]) => {
      if (cancelled) return;
      setPaymentSettings(liveSettings);
      setDeviceClaimed(claimed);
    });
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  const [activatingTrial, setActivatingTrial] = useState(false);
  const [screenshot, setScreenshot] = useState<string>(subscription.paymentScreenshot || '');
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedNum, setCopiedNum] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isPending = subscription.status === 'pending_verification';
  const isExpired = subscription.status === 'expired';
  const waUrl = buildWhatsAppUrl(paymentSettings.whatsappNumber);

  const handleStartTrial = async () => {
    setError(null);
    setNotice(null);
    setActivatingTrial(true);
    try {
      const sub = await activateFreeTrial(session);
      onActivated(sub);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not activate free trial.');
    } finally {
      setActivatingTrial(false);
    }
  };

  const handleCopyAccount = async () => {
    if (!paymentSettings.accountNumber) return;
    try {
      await navigator.clipboard.writeText(paymentSettings.accountNumber);
      setCopiedNum(true);
      setTimeout(() => setCopiedNum(false), 1800);
    } catch {
      const el = document.createElement('textarea');
      el.value = paymentSettings.accountNumber;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopiedNum(true);
      setTimeout(() => setCopiedNum(false), 1800);
    }
  };

  const handleScreenshotUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setCompressing(true);
    try {
      const file = files[0];
      if (!file.type.startsWith('image/')) {
        throw new Error('Please choose an image screenshot (JPG, PNG, or WebP).');
      }
      const compressed = await compressImageFile(file);
      setScreenshot(compressed.dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process screenshot.');
    } finally {
      setCompressing(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmitPayment = async () => {
    setError(null);
    setNotice(null);
    if (!screenshot) {
      setError('Please upload your Meezan Bank (Raast) payment screenshot first.');
      return;
    }
    setSubmitting(true);
    try {
      const sub = await submitPaymentScreenshot(session, screenshot);
      onActivated(sub);
      setNotice('Payment screenshot submitted! Super Admin will verify and activate your Pro plan within 24 hours.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit payment screenshot.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/70 flex flex-col">
      {/* Top publisher bar */}
      <div className="w-full border-b border-emerald-100 bg-white py-1.5 px-4 text-center">
        <span className="text-[11px] font-medium tracking-wide text-emerald-800/85">
          Published by Hammad Saleem
        </span>
      </div>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-xl space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-3 min-w-0">
              <div className="rounded-xl border border-emerald-100 bg-white p-2 shadow-sm shrink-0">
                <BrandLogo size={36} />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-slate-900 truncate">Choose Your Plan</h1>
                <p className="text-xs text-slate-500 truncate">
                  {session.name} · {session.email}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 cursor-pointer shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>

          {isExpired && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <Clock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>Your previous plan has expired. Please upgrade to the 1 Month Pro Plan below to continue checking papers.</span>
            </div>
          )}

          {isPending && (
            <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
              <Clock className="h-4 w-4 shrink-0 mt-0.5 text-emerald-700" />
              <div>
                <div className="font-bold">Payment Verification Pending</div>
                <p className="mt-0.5">Your screenshot has been sent to the Super Admin. Once marked Active, your 30-day Pro plan unlocks immediately.</p>
              </div>
            </div>
          )}

          {/* 1. TOP — 1 WEEK FREE TRIAL */}
          <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>1 Week Free Trial</span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Try all Al-Ham Nibras features completely free for 7 days on this device.
                </p>
              </div>
              <span className="font-mono text-sm font-bold text-emerald-700 shrink-0">PKR 0</span>
            </div>

            <button
              type="button"
              onClick={() => void handleStartTrial()}
              disabled={activatingTrial || deviceClaimed}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 px-4 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer min-h-[48px]"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {activatingTrial
                  ? 'Activating Trial...'
                  : deviceClaimed
                  ? 'Free Trial Already Claimed on This Device'
                  : 'Start 1 Week Free Trial (7 Days Free)'}
              </span>
            </button>
          </section>

          {/* 2. MIDDLE — 1 MONTH PRO PLAN (PKR 50 / Month) — Meezan Bank (Raast) ONLY */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100">
                  <Landmark className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">1 Month Pro Plan</h2>
                  <p className="text-xs text-slate-500">Full 30-day access · Meezan Bank (Raast Transfer)</p>
                </div>
              </div>
              <span className="font-mono text-base font-bold text-slate-900 shrink-0">
                PKR 50<span className="text-[11px] font-medium text-slate-500"> / mo</span>
              </span>
            </div>

            {/* Meezan Bank (Raast) Details — NO IBAN, NO QR Code */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-medium">Bank Name</span>
                <span className="font-bold text-slate-900">{paymentSettings.bankName}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 font-medium">Account Title</span>
                <span className="font-bold text-slate-900">{paymentSettings.accountTitle}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <span className="text-slate-500 font-medium">Meezan Raast Account Number</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-emerald-800 tracking-wide">
                    {paymentSettings.accountNumber || 'Set in Admin Settings'}
                  </span>
                  {paymentSettings.accountNumber && (
                    <button
                      type="button"
                      onClick={() => void handleCopyAccount()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                    >
                      {copiedNum ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedNum ? 'Copied' : 'Copy Number'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Screenshot Upload */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">Payment Screenshot</span>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={compressing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>{compressing ? 'Compressing...' : screenshot ? 'Change Screenshot' : 'Upload Screenshot'}</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleScreenshotUpload(e.target.files)}
                />
              </div>

              {screenshot && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center gap-3">
                  <img
                    src={screenshot}
                    alt="Uploaded payment screenshot preview"
                    className="h-16 w-16 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                  <div className="text-xs text-slate-600 min-w-0">
                    <div className="font-semibold text-slate-900">Screenshot attached</div>
                    <div className="text-[11px] text-slate-500">Click below to submit for Super Admin verification.</div>
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {notice && !error && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{notice}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSubmitPayment()}
                disabled={submitting || !screenshot}
                className="w-full rounded-xl bg-slate-900 py-3 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer min-h-[46px]"
              >
                {submitting ? 'Submitting Screenshot...' : 'Submit Payment Screenshot'}
              </button>
            </div>

            {/* Urdu Verification Notice */}
            <p
              dir="rtl"
              className="font-urdu rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-2.5 text-center text-sm text-emerald-950"
            >
              اپنا ادائیگی کا اسکرین شاٹ ایپ میں اپ لوڈ کر دیں۔ 24 گھنٹے کے اندر تصدیق (Verify) ہونے کے بعد آپ کا پرو اکاؤنٹ ایکٹیو ہو جائے گا۔
            </p>
          </section>

          {/* 3. BOTTOM — Urdu Security Trust Note */}
          <div className="rounded-2xl border border-emerald-200 bg-white px-4 py-3.5 flex items-center gap-3 shadow-sm">
            <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
            <p dir="rtl" className="font-urdu flex-1 text-right text-sm text-slate-800">
              یہ ایپ 100% محفوظ (Secure) ہے، ڈرنے کی کوئی ضرورت نہیں ہے۔ آپ کا ڈیٹا اور اکاؤنٹ مکمل طور پر محفوظ ہے۔
            </p>
          </div>

          {/* 4. WHATSAPP SUPPORT BUTTON (No Calls) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm text-center space-y-2">
            <div className="text-xs font-bold text-slate-800">
              Sirf WhatsApp Message Karein — Call Na Karein (WhatsApp Only, No Calls)
            </div>
            {waUrl ? (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors min-h-[44px]"
              >
                <MessageCircle className="h-4 w-4" />
                <span className="font-mono">{paymentSettings.whatsappNumber}</span>
              </a>
            ) : (
              <p className="text-[11px] text-slate-500">
                WhatsApp support number can be configured by Super Admin in Payment Settings.
              </p>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
