import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  FileText,
  KeyRound,
  LogOut,
  PlayCircle,
  ScanLine,
  ShieldCheck,
  FileCheck2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {BrandLogo} from '@/src/components/BrandLogo';
import {LoginScreen} from '@/src/components/LoginScreen';
import {ApiKeySetup} from '@/src/components/ApiKeySetup';
import {PWAInstallButton} from '@/src/components/PWAInstallButton';
import {AdminManagementTab} from '@/src/components/AdminManagementTab';
import {QuestionPaperSetupTab} from '@/src/components/QuestionPaperSetupTab';
import {PaperCheckingTab} from '@/src/components/PaperCheckingTab';
import {ResultDashboardTab} from '@/src/components/ResultDashboardTab';
import {StudentResultCard} from '@/src/components/StudentResultCard';
import {BatchResultReport} from '@/src/components/BatchResultReport';
import {SubscriptionGate} from '@/src/components/SubscriptionGate';
import {VideoGuideTab} from '@/src/components/VideoGuideTab';
import {useOnlineStatus} from '@/src/hooks/useOnlineStatus';
import {onAuthStateChanged} from 'firebase/auth';
import {auth, isFirebaseConfigured} from '@/src/lib/firebaseConfig';
import {
  clearAllUserResults,
  deleteUserResult,
  firebaseSignOut,
  getUserResults,
  isSubscriptionActive,
  isVerifiedSuperAdmin,
  loadActiveTab,
  loadGeminiApiKey,
  loadGeminiModel,
  loadQuickPrefs,
  loadSession,
  loadTeacherDraft,
  loadUserSubscription,
  loadUserSubscriptionSync,
  purgeTemporaryCaches,
  saveActiveTab,
  saveCheckedBatchResults,
  saveGeminiModel,
  saveSession,
  saveTeacherDraft,
  verifySessionActive,
} from '@/src/lib/storage';
import type {
  CheckingMode,
  QuestionPaperData,
  SessionInfo,
  SolvedMcqKey,
  StudentResultFile,
  Subject,
  SubscriptionInfo,
  UploadedSheet,
  WorkspaceTab,
} from '@/src/types/app';

export default function App() {
  const isOnline = useOnlineStatus();

  // Synchronous instant-resume state from localStorage (never flashes "Restore your session")
  const [session, setSession] = useState<SessionInfo | null>(() => loadSession());
  const [authBanner, setAuthBanner] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState<string>(() => {
    const s = loadSession();
    return s ? loadGeminiApiKey(s.userId) : '';
  });
  const [geminiModel, setGeminiModel] = useState<string>(() => {
    const s = loadSession();
    return s ? loadGeminiModel(s.userId) : '';
  });
  const [showApiModal, setShowApiModal] = useState(false);

  const [subscription, setSubscription] = useState<SubscriptionInfo>(() => {
    const s = loadSession();
    return s && s.role === 'teacher' ? loadUserSubscriptionSync(s.userId) : {status: 'none'};
  });

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => {
    const s = loadSession();
    return s ? loadActiveTab(s.userId, s.role) : 'setup';
  });

  // Fast-boot preferences + IndexedDB-backed workspace draft
  const [subject, setSubject] = useState<Subject>(() => {
    const s = loadSession();
    return s ? loadQuickPrefs(s.userId).subject : 'Physics';
  });
  const [checkingMode, setCheckingMode] = useState<CheckingMode>(() => {
    const s = loadSession();
    return s ? loadQuickPrefs(s.userId).checkingMode : 'fair';
  });
  const [paperText, setPaperText] = useState('');
  const [paperImages, setPaperImages] = useState<string[]>([]);
  const [mcqKeys, setMcqKeys] = useState<SolvedMcqKey[]>([]);
  const [questionPaper, setQuestionPaper] = useState<QuestionPaperData | null>(null);
  const [sheets, setSheets] = useState<UploadedSheet[]>([]);
  const [latestBatchResults, setLatestBatchResults] = useState<StudentResultFile[]>([]);
  const [results, setResults] = useState<StudentResultFile[]>([]);
  const [draftHydratedFor, setDraftHydratedFor] = useState<string | null>(null);
  const [adminRefreshSignal, setAdminRefreshSignal] = useState(0);

  // Target student result card OR consolidated batch report for 1-click PDF / Print output
  const [printTarget, setPrintTarget] = useState<StudentResultFile | null>(null);
  const [batchPrint, setBatchPrint] = useState<{
    title: string;
    schoolName: string;
    subject: string;
    results: StudentResultFile[];
  } | null>(null);

  const draftRef = useRef({
    subject,
    checkingMode,
    paperText,
    paperImages,
    mcqKeys,
    questionPaper,
    sheets,
    latestBatchResults,
  });

  draftRef.current = {
    subject,
    checkingMode,
    paperText,
    paperImages,
    mcqKeys,
    questionPaper,
    sheets,
    latestBatchResults,
  };

  const clearInMemoryWorkspace = useCallback(() => {
    setSession(null);
    setShowApiModal(false);
    setPrintTarget(null);
    setBatchPrint(null);
    setSubscription({status: 'none'});
    setApiKey('');
    setGeminiModel('');
    setResults([]);
    setLatestBatchResults([]);
    setSheets([]);
    setQuestionPaper(null);
    setPaperImages([]);
    setMcqKeys([]);
    setPaperText('');
    setDraftHydratedFor(null);
  }, []);

  // Listen to Firebase Auth state changes — immediately purge memory & temp caches on mismatch/drop
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    let firstEvent = true;
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      if (!session) {
        firstEvent = false;
        return;
      }
      if (firstEvent && !fbUser && (typeof navigator !== 'undefined' && !navigator.onLine)) {
        firstEvent = false;
        return;
      }
      firstEvent = false;
      if (session.authProvider === 'google' && (!fbUser || fbUser.uid !== session.userId)) {
        purgeTemporaryCaches();
        clearInMemoryWorkspace();
        setAuthBanner('Your Google session ended. Please sign in again.');
        return;
      }
      if (session.role === 'admin' && fbUser) {
        if ((fbUser.email || '').trim().toLowerCase() !== 'aw6634760@gmail.com') {
          void firebaseSignOut();
          purgeTemporaryCaches();
          clearInMemoryWorkspace();
          setAuthBanner('Admin access is strictly restricted to aw6634760@gmail.com.');
        } else {
          setAdminRefreshSignal((n) => n + 1);
        }
      }
    });
    return () => unsubscribe();
  }, [session, clearInMemoryWorkspace]);

  // Validate active teacher account status (blocked/expired) silently in background
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void verifySessionActive(session).then((check) => {
      if (cancelled || check.active) return;
      saveSession(null);
      setSession(null);
      setAuthBanner(check.reason || 'Your session is no longer active.');
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Hydrate full IndexedDB draft + isolated saved results + subscription status when session changes
  useEffect(() => {
    if (!session) {
      setDraftHydratedFor(null);
      return;
    }
    let cancelled = false;
    const ownerId = session.userId;

    void Promise.all([
      loadTeacherDraft(ownerId),
      getUserResults(session),
      session.role === 'teacher' ? loadUserSubscription(ownerId) : Promise.resolve<SubscriptionInfo>({status: 'pro_active'}),
    ]).then(([draft, savedResults, sub]) => {
      if (cancelled) return;
      setSubject(draft.subject);
      setCheckingMode(draft.checkingMode);
      setPaperText(draft.paperTextInput || '');
      setPaperImages(draft.paperImages || []);
      setMcqKeys(draft.mcqKeys || []);
      setQuestionPaper(draft.questionPaper || null);
      setSheets(draft.sheets || []);
      setLatestBatchResults(draft.latestBatchResults || []);
      setResults(savedResults);
      setSubscription(sub);
      setDraftHydratedFor(ownerId);
    });

    return () => {
      cancelled = true;
    };
  }, [session]);

  // Persist workspace draft continuously to IndexedDB + localStorage prefs
  const flushDraft = useCallback(() => {
    if (!session || draftHydratedFor !== session.userId) return;
    const snap = draftRef.current;
    void saveTeacherDraft({
      ownerId: session.userId,
      subject: snap.subject,
      checkingMode: snap.checkingMode,
      questionPaper: snap.questionPaper,
      paperTextInput: snap.paperText,
      paperImages: snap.paperImages,
      mcqKeys: snap.mcqKeys,
      sheets: snap.sheets,
      latestBatchResults: snap.latestBatchResults,
      updatedAt: new Date().toISOString(),
    });
  }, [session, draftHydratedFor]);

  useEffect(() => {
    if (!session || draftHydratedFor !== session.userId) return;
    const timer = window.setTimeout(flushDraft, 220);
    return () => window.clearTimeout(timer);
  }, [
    session,
    draftHydratedFor,
    subject,
    checkingMode,
    paperText,
    paperImages,
    mcqKeys,
    questionPaper,
    sheets,
    latestBatchResults,
    flushDraft,
  ]);

  // Flush immediately when minimizing/switching mobile apps
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushDraft();
      }
    };
    const onPageHide = () => flushDraft();
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushDraft]);

  // Handle login success
  const handleLoginSuccess = (newSession: SessionInfo) => {
    setAuthBanner(null);
    setSession(newSession);
    const savedKey = loadGeminiApiKey(newSession.userId);
    setApiKey(savedKey);
    setGeminiModel(loadGeminiModel(newSession.userId));
    setSubscription(
      newSession.role === 'teacher'
        ? loadUserSubscriptionSync(newSession.userId)
        : {status: 'pro_active'},
    );
    const tab = loadActiveTab(newSession.userId, newSession.role);
    setActiveTab(newSession.role === 'admin' ? tab : tab === 'admin' ? 'setup' : tab);
    const prefs = loadQuickPrefs(newSession.userId);
    setSubject(prefs.subject);
    setCheckingMode(prefs.checkingMode);
  };

  // Handle logout (immediately wipe active session memory + un-scoped temp caches)
  const handleLogout = () => {
    flushDraft();
    void firebaseSignOut();
    purgeTemporaryCaches();
    saveSession(null);
    clearInMemoryWorkspace();
  };

  const handleModelDetected = useCallback(
    (model: string) => {
      if (!session || !model) return;
      saveGeminiModel(session.userId, model);
      setGeminiModel(model);
    },
    [session],
  );

  const changeTab = (tab: WorkspaceTab) => {
    if (tab === 'admin' && !isVerifiedSuperAdmin(session)) return;
    setActiveTab(tab);
    if (session) saveActiveTab(session.userId, tab);
  };

  const handleBatchComplete = async (files: StudentResultFile[]) => {
    if (!session) return;
    await saveCheckedBatchResults(session, files);
    setLatestBatchResults(files);
    const refreshed = await getUserResults(session);
    setResults(refreshed);
    setAdminRefreshSignal((n) => n + 1);
  };

  const handleDeleteResult = async (resultId: string) => {
    if (!session) return;
    await deleteUserResult(session, resultId);
    setResults((prev) => prev.filter((r) => r.id !== resultId));
    setLatestBatchResults((prev) => prev.filter((r) => r.id !== resultId));
    setAdminRefreshSignal((n) => n + 1);
  };

  const handleClearAllResults = async () => {
    if (!session) return;
    await clearAllUserResults(session);
    setResults([]);
    setLatestBatchResults([]);
    setAdminRefreshSignal((n) => n + 1);
  };

  const handlePrintResult = (result: StudentResultFile) => {
    setBatchPrint(null);
    setPrintTarget(result);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handlePrintBatch = (batchResults: StudentResultFile[], title: string) => {
    if (batchResults.length === 0) return;
    setPrintTarget(null);
    const uniqueSubjects = Array.from(new Set(batchResults.map((r) => r.subject)));
    setBatchPrint({
      title,
      schoolName: session?.schoolName || batchResults[0].schoolName,
      subject: uniqueSubjects.length === 1 ? uniqueSubjects[0] : 'All Subjects',
      results: batchResults,
    });
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  // 1. Logged out -> Centered Dual Login Screen
  if (!session) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} bannerMessage={authBanner} />;
  }

  // 2. Teacher BYOK Gate (immediately after School/Teacher login if no personal key saved)
  if (session.role === 'teacher' && !apiKey && isOnline) {
    return (
      <ApiKeySetup
        userId={session.userId}
        userName={session.name}
        schoolName={session.schoolName}
        onComplete={(savedKey, detectedModel) => {
          setApiKey(savedKey);
          if (detectedModel !== undefined) {
            setGeminiModel(detectedModel);
          }
        }}
      />
    );
  }

  // 3. One-Time Persistent Plan & Meezan Bank Payment Gate (Teachers only; Admin skips)
  if (session.role === 'teacher' && !isSubscriptionActive(subscription)) {
    return (
      <SubscriptionGate
        session={session}
        subscription={subscription}
        onActivated={(nextSub) => setSubscription(nextSub)}
        onLogout={handleLogout}
      />
    );
  }

  // Navigation tabs (Admin Management strictly visible ONLY to verified Super Admin email)
  const canAccessAdmin = isVerifiedSuperAdmin(session);
  const navTabs: Array<{id: WorkspaceTab; label: string; shortLabel: string; icon: React.ReactNode}> = [
    ...(canAccessAdmin
      ? [
          {
            id: 'admin' as WorkspaceTab,
            label: 'Admin Management',
            shortLabel: 'Admin',
            icon: <ShieldCheck className="h-4 w-4 shrink-0" />,
          },
        ]
      : []),
    {
      id: 'setup',
      label: 'Question Paper Setup',
      shortLabel: 'Paper Setup',
      icon: <FileText className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'checking',
      label: 'Paper Sheets & Checking',
      shortLabel: 'Check Sheets',
      icon: <ScanLine className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'results',
      label: 'Result Dashboard',
      shortLabel: 'Results',
      icon: <FileCheck2 className="h-4 w-4 shrink-0" />,
    },
    {
      id: 'guide',
      label: 'Video Guide',
      shortLabel: 'Video Guide',
      icon: <PlayCircle className="h-4 w-4 shrink-0" />,
    },
  ];

  const resolvedTab: WorkspaceTab =
    activeTab === 'admin' && !canAccessAdmin ? 'setup' : activeTab;

  return (
    <>
      <div className="screen-only-root min-h-screen bg-slate-50/70 flex flex-col">
        {/* Sticky compact top bar (keeps mobile sticky height well under 15%) */}
        <div className="sticky top-0 z-30 bg-white border-b border-slate-200">
          {/* Very top center credit badge */}
          <div className="w-full border-b border-emerald-100 bg-emerald-50/50 py-1 px-3 text-center">
            <span className="text-[11px] font-medium tracking-wide text-emerald-900/85">
              Published by Hammad Saleem
            </span>
          </div>

          {/* Main Header */}
          <header className="max-w-7xl mx-auto flex items-center justify-between gap-3 px-3 sm:px-6 h-14">
            {/* Logo & Brand */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <BrandLogo size={32} className="shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-sm sm:text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                  Al-Ham Nibras
                </div>
                <div className="hidden sm:block text-[11px] text-slate-500 truncate max-w-[200px]">
                  {session.name} · {session.schoolName}
                </div>
              </div>
            </div>

            {/* Right controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Online / Offline indicator pill (real live navigator.onLine telemetry) */}
              <div
                className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                  isOnline
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
                title={isOnline ? 'Connected to internet' : 'Offline — saved results remain accessible'}
              >
                {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </div>

              <PWAInstallButton />

              <button
                type="button"
                onClick={() => setShowApiModal(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer min-h-[34px]"
                title="API Settings"
              >
                <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                <span className="hidden md:inline">API Settings</span>
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors whitespace-nowrap cursor-pointer min-h-[34px]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </header>

          {/* 4 Clear Top Navigation Tabs */}
          <nav
            className="max-w-7xl mx-auto px-2 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar border-t border-slate-100"
            aria-label="Workspace navigation"
          >
            {navTabs.map((tab) => {
              const active = resolvedTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => changeTab(tab.id)}
                  className={`relative inline-flex items-center gap-1.5 px-3 sm:px-4 py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer min-h-[42px] ${
                    active ? 'text-emerald-700' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.icon}
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  {tab.id === 'results' && results.length > 0 && (
                    <span className="ml-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                      ({results.length})
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-t bg-emerald-600" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Mobile user identity subtitle line */}
        <div className="sm:hidden px-4 pt-3 text-xs text-slate-500 truncate">
          Signed in as <strong className="text-slate-800">{session.name}</strong> · {session.schoolName}
        </div>

        {/* Main Workspace Content */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6">
          {resolvedTab === 'admin' && canAccessAdmin && (
            <AdminManagementTab session={session} refreshSignal={adminRefreshSignal} />
          )}

          {resolvedTab === 'setup' && (
            <QuestionPaperSetupTab
              subject={subject}
              onSubjectChange={setSubject}
              paperText={paperText}
              onPaperTextChange={setPaperText}
              paperImages={paperImages}
              onPaperImagesChange={setPaperImages}
              mcqKeys={mcqKeys}
              onMcqKeysChange={setMcqKeys}
              questionPaper={questionPaper}
              onQuestionPaperChange={setQuestionPaper}
              apiKey={apiKey}
              geminiModel={geminiModel}
              onModelDetected={handleModelDetected}
              isOnline={isOnline}
              onOpenApiSettings={() => setShowApiModal(true)}
              onGoToChecking={() => changeTab('checking')}
            />
          )}

          {resolvedTab === 'checking' && (
            <PaperCheckingTab
              session={session}
              subject={subject}
              checkingMode={checkingMode}
              onCheckingModeChange={setCheckingMode}
              questionPaper={questionPaper}
              mcqKeys={mcqKeys}
              sheets={sheets}
              onSheetsChange={setSheets}
              latestBatchResults={latestBatchResults}
              onBatchComplete={handleBatchComplete}
              apiKey={apiKey}
              geminiModel={geminiModel}
              onModelDetected={handleModelDetected}
              isOnline={isOnline}
              onOpenApiSettings={() => setShowApiModal(true)}
              onPrintResult={handlePrintResult}
              onPrintBatch={handlePrintBatch}
              onDeleteResult={(id) => void handleDeleteResult(id)}
              onClearAllResults={() => void handleClearAllResults()}
              onOpenResultsTab={() => changeTab('results')}
            />
          )}

          {resolvedTab === 'results' && (
            <ResultDashboardTab
              results={results}
              isOnline={isOnline}
              onPrintResult={handlePrintResult}
              onPrintBatch={handlePrintBatch}
              onDeleteResult={(id) => void handleDeleteResult(id)}
              onClearAllResults={() => void handleClearAllResults()}
              onGoToChecking={() => changeTab('checking')}
            />
          )}

          {resolvedTab === 'guide' && <VideoGuideTab />}
        </main>

        {/* Quiet minimal footer */}
        <footer className="py-4 px-4 text-center text-[11px] text-slate-400 border-t border-slate-100 bg-white">
          Al-Ham Nibras · Published by Hammad Saleem
        </footer>

        {/* API Settings Modal */}
        {showApiModal && (
          <ApiKeySetup
            isModal
            userId={session.userId}
            userName={session.name}
            schoolName={session.schoolName}
            onComplete={(savedKey, detectedModel) => {
              setApiKey(savedKey);
              if (detectedModel !== undefined) {
                setGeminiModel(detectedModel);
              }
              setShowApiModal(false);
            }}
            onCancel={() => setShowApiModal(false)}
          />
        )}
      </div>

      {/* Dedicated Print / Save PDF surface (renders ONLY the selected student card or consolidated batch report) */}
      {(batchPrint || printTarget) && (
        <div className="print-only-container p-2">
          {batchPrint ? (
            <BatchResultReport
              title={batchPrint.title}
              schoolName={batchPrint.schoolName}
              subject={batchPrint.subject}
              results={batchPrint.results}
            />
          ) : printTarget ? (
            <StudentResultCard result={printTarget} onPrint={() => undefined} isPrintPreview />
          ) : null}
        </div>
      )}
    </>
  );
}
