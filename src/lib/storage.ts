import type {
  AppUser,
  CheckingMode,
  PaymentSettings,
  SessionInfo,
  StudentResultFile,
  Subject,
  SubscriptionInfo,
  TeacherDraftState,
  WorkspaceTab,
} from '@/src/types/app';
import {createId, sha256Hex} from '@/src/utils/crypto';
import {auth, db, googleProvider, isFirebaseConfigured} from '@/src/lib/firebaseConfig';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';

/**
 * Recursively strips `undefined` properties because Cloud Firestore rejects them.
 */
function cleanForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cleanForFirestore(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = cleanForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as {code?: unknown}).code || '')
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in cancelled. Please try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : ''}) is not yet authorized in Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled yet in Firebase Console → Authentication → Sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google Sign-In. Check your internet connection.';
    default:
      return err instanceof Error ? err.message : 'Google sign-in failed. Please try again.';
  }
}

export async function firebaseSignOut(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // Ignore if no active Firebase Auth session
  }
}

// ---------------------------------------------------------------------------
// Super Admin Identity (stored strictly as normalized emails + SHA-256 hash)
// ---------------------------------------------------------------------------
export const SUPER_ADMIN_EMAIL = 'aw6634760@gmail.com';
const ADMIN_EMAILS = new Set([SUPER_ADMIN_EMAIL]);
const ADMIN_USER_ID = 'super_admin_hammad';
// SHA-256 digest of the configured Super Admin password
const ADMIN_PASSWORD_DIGEST = 'f7ea2c67aab9e60cce0539b04187057b482c8f3689026e72034ad6c17a5d00f9';

/**
 * Verifies that the active session belongs strictly to the Super Admin
 * (aw6634760@gmail.com). When `requireLiveAuth` is true and online, also
 * enforces `auth.currentUser?.email === 'aw6634760@gmail.com'`.
 */
export function isVerifiedSuperAdmin(
  session: SessionInfo | null | undefined,
  options?: {requireLiveAuth?: boolean},
): boolean {
  if (!session || session.role !== 'admin') return false;
  if (session.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) return false;
  const fbUser = isFirebaseConfigured() ? auth.currentUser : null;
  if (fbUser && (fbUser.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
    return false;
  }
  if (
    options?.requireLiveAuth &&
    isFirebaseConfigured() &&
    (typeof navigator === 'undefined' || navigator.onLine)
  ) {
    return Boolean(fbUser && (fbUser.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL);
  }
  return true;
}

/**
 * Waits for Firebase Auth to finish restoring persisted credentials on reload
 * so `auth.currentUser` is never checked prematurely.
 */
export async function waitForFirebaseAuthReady(): Promise<void> {
  if (!isFirebaseConfigured()) return;
  if (typeof auth.authStateReady === 'function') {
    await Promise.race([
      auth.authStateReady(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 4000)),
    ]);
    return;
  }
  await new Promise<void>((resolve) => {
    let done = false;
    const timer = window.setTimeout(() => {
      if (!done) {
        done = true;
        resolve();
      }
    }, 4000);
    const unsub = onAuthStateChanged(auth, () => {
      if (!done) {
        done = true;
        window.clearTimeout(timer);
        unsub();
        resolve();
      }
    });
  });
}

function assertSuperAdmin(session: SessionInfo | null | undefined, requireLiveAuth = false): void {
  if (!isVerifiedSuperAdmin(session, {requireLiveAuth})) {
    throw new Error('Unauthorized: Super Admin access is strictly restricted to aw6634760@gmail.com.');
  }
}

async function assertSuperAdminAsync(
  session: SessionInfo | null | undefined,
  requireLiveAuth = false,
): Promise<void> {
  if (!session || session.role !== 'admin' || session.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
    throw new Error('Unauthorized: Super Admin access is strictly restricted to aw6634760@gmail.com.');
  }
  if (isFirebaseConfigured()) {
    await waitForFirebaseAuthReady();
    const fbUser = auth.currentUser;
    if (fbUser && (fbUser.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL) {
      throw new Error('Unauthorized: Super Admin access is strictly restricted to aw6634760@gmail.com.');
    }
    if (
      requireLiveAuth &&
      (typeof navigator === 'undefined' || navigator.onLine) &&
      !fbUser
    ) {
      throw new Error(
        'Firebase Admin session is not connected yet. Please log out and sign in once with Email & Password to reconnect Cloud Firestore.',
      );
    }
  }
}

// ---------------------------------------------------------------------------
// localStorage keys (strictly UID-namespaced: nibras_{uid}_{scope})
// ---------------------------------------------------------------------------
const LS_SESSION = 'alham_nibras_session_v1';
const LS_LEGACY_USERS_CACHE = 'alham_nibras_users_cache_v1';
const LS_LEGACY_RESULTS_CACHE = 'alham_nibras_results_cache_v1';
const LS_DEVICE_ID = 'alham_nibras_device_id_v1';
const LS_CLAIMED_TRIALS = 'alham_nibras_claimed_trial_devices_v1';
const LS_PAYMENT_SETTINGS = 'alham_nibras_payment_settings_v1';

// Legacy prefixes read once for seamless migration, never written to
const LS_TAB_PREFIX = 'alham_nibras_tab_v1_';
const LS_API_KEY_PREFIX = 'alham_nibras_gemini_key_v1_';
const LS_PREFS_PREFIX = 'alham_nibras_prefs_v1_';
const LS_SUB_PREFIX = 'alham_nibras_sub_v1_';

function nibrasKey(uid: string, name: 'apiKey' | 'geminiModel' | 'tab' | 'prefs' | 'subscription' | 'results' | 'papers'): string {
  const safeUid = (uid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid) throw new Error('Invalid user namespace.');
  return `nibras_${safeUid}_${name}`;
}

/**
 * Purges un-scoped/temporary caches and active session token on logout or auth
 * state change so a shared device never exposes any prior user's data.
 */
export function purgeTemporaryCaches(): void {
  try {
    localStorage.removeItem(LS_SESSION);
    localStorage.removeItem(LS_LEGACY_USERS_CACHE);
    localStorage.removeItem(LS_LEGACY_RESULTS_CACHE);
  } catch {
    // Ignore storage removal errors
  }
}

// ---------------------------------------------------------------------------
// IndexedDB setup (offline-safe storage for large sheets & full result history)
// ---------------------------------------------------------------------------
const DB_NAME = 'alham_nibras_db';
const DB_VERSION = 1;
const STORE_USERS = 'users';
const STORE_RESULTS = 'results';
const STORE_DRAFTS = 'drafts';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_USERS)) {
        db.createObjectStore(STORE_USERS, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_RESULTS)) {
        const rs = db.createObjectStore(STORE_RESULTS, {keyPath: 'id'});
        rs.createIndex('ownerId', 'ownerId', {unique: false});
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, {keyPath: 'ownerId'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
  return dbPromise;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDB();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbGetAllByOwner<T>(storeName: string, ownerId: string): Promise<T[]> {
  if (!ownerId) return [];
  try {
    const db = await openDB();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      if (store.indexNames.contains('ownerId')) {
        const req = store.index('ownerId').getAll(IDBKeyRange.only(ownerId));
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => reject(req.error);
      } else {
        const req = store.getAll();
        req.onsuccess = () => {
          const all = (req.result as Array<T & {ownerId?: string}>) || [];
          resolve(all.filter((row) => row.ownerId === ownerId));
        };
        req.onerror = () => reject(req.error);
      }
    });
  } catch {
    return [];
  }
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  try {
    const db = await openDB();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Graceful localStorage fallback handled by caller
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore IDB failure gracefully
  }
}

function safeReadLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteLS(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully; IndexedDB keeps full state
  }
}

// ---------------------------------------------------------------------------
// Sync Mode helper
// ---------------------------------------------------------------------------
export function getSyncMode(): 'firebase' | 'local' {
  return isFirebaseConfigured() ? 'firebase' : 'local';
}

// ---------------------------------------------------------------------------
// Session & Instant Resume Persistence
// ---------------------------------------------------------------------------
export function loadSession(): SessionInfo | null {
  return safeReadLS<SessionInfo | null>(LS_SESSION, null);
}

export function saveSession(session: SessionInfo | null): void {
  if (!session) {
    try {
      localStorage.removeItem(LS_SESSION);
    } catch {
      // Ignore
    }
    return;
  }
  safeWriteLS(LS_SESSION, session);
}

export function loadActiveTab(userId: string, role: 'teacher' | 'admin'): WorkspaceTab {
  const fallback: WorkspaceTab = role === 'admin' ? 'admin' : 'setup';
  const saved =
    safeReadLS<string | null>(nibrasKey(userId, 'tab'), null) ??
    safeReadLS<string | null>(`${LS_TAB_PREFIX}${userId}`, null);
  if (saved === 'admin' && role !== 'admin') return 'setup';
  if (saved === 'admin' || saved === 'setup' || saved === 'checking' || saved === 'results') {
    return saved;
  }
  return fallback;
}

export function saveActiveTab(userId: string, tab: WorkspaceTab): void {
  safeWriteLS(nibrasKey(userId, 'tab'), tab);
}

// ---------------------------------------------------------------------------
// BYOK Gemini API Key (strictly isolated per logged-in user: nibras_{uid}_apiKey)
// ---------------------------------------------------------------------------
const LS_MODEL_PREFIX = 'alham_nibras_gemini_model_v1_';

function sanitizeKey(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

export function loadGeminiApiKey(userId: string): string {
  try {
    const scoped = localStorage.getItem(nibrasKey(userId, 'apiKey'));
    if (scoped) return sanitizeKey(scoped);
    const legacy = localStorage.getItem(`${LS_API_KEY_PREFIX}${userId}`);
    if (legacy) {
      const clean = sanitizeKey(legacy);
      localStorage.setItem(nibrasKey(userId, 'apiKey'), clean);
      localStorage.removeItem(`${LS_API_KEY_PREFIX}${userId}`);
      return clean;
    }
    return '';
  } catch {
    return '';
  }
}

export function saveGeminiApiKey(userId: string, apiKey: string): void {
  try {
    const clean = sanitizeKey(apiKey);
    const prev = loadGeminiApiKey(userId);
    const keyName = nibrasKey(userId, 'apiKey');
    const modelName = nibrasKey(userId, 'geminiModel');
    if (!clean) {
      localStorage.removeItem(keyName);
      localStorage.removeItem(modelName);
      localStorage.removeItem(`${LS_API_KEY_PREFIX}${userId}`);
      localStorage.removeItem(`${LS_MODEL_PREFIX}${userId}`);
    } else {
      localStorage.setItem(keyName, clean);
      localStorage.removeItem(`${LS_API_KEY_PREFIX}${userId}`);
      if (prev && prev !== clean) {
        localStorage.removeItem(modelName);
        localStorage.removeItem(`${LS_MODEL_PREFIX}${userId}`);
      }
    }
  } catch {
    // Ignore storage error
  }
}

export function loadGeminiModel(userId: string): string {
  try {
    const scoped = localStorage.getItem(nibrasKey(userId, 'geminiModel'));
    if (scoped) return scoped.trim();
    const legacy = localStorage.getItem(`${LS_MODEL_PREFIX}${userId}`);
    if (legacy) {
      localStorage.setItem(nibrasKey(userId, 'geminiModel'), legacy.trim());
      localStorage.removeItem(`${LS_MODEL_PREFIX}${userId}`);
      return legacy.trim();
    }
    return '';
  } catch {
    return '';
  }
}

export function saveGeminiModel(userId: string, model: string): void {
  try {
    const clean = model.trim().replace(/^models\//, '');
    if (!clean) {
      localStorage.removeItem(nibrasKey(userId, 'geminiModel'));
      localStorage.removeItem(`${LS_MODEL_PREFIX}${userId}`);
    } else {
      localStorage.setItem(nibrasKey(userId, 'geminiModel'), clean);
      localStorage.removeItem(`${LS_MODEL_PREFIX}${userId}`);
    }
  } catch {
    // Ignore storage error
  }
}

// ---------------------------------------------------------------------------
// Fast-boot preferences (strictly isolated per uid: nibras_{uid}_prefs)
// ---------------------------------------------------------------------------
export interface QuickPrefs {
  subject: Subject;
  checkingMode: CheckingMode;
}

export function loadQuickPrefs(userId: string): QuickPrefs {
  return (
    safeReadLS<QuickPrefs | null>(nibrasKey(userId, 'prefs'), null) ||
    safeReadLS<QuickPrefs>(`${LS_PREFS_PREFIX}${userId}`, {
      subject: 'Physics',
      checkingMode: 'fair',
    })
  );
}

export function saveQuickPrefs(userId: string, prefs: QuickPrefs): void {
  safeWriteLS(nibrasKey(userId, 'prefs'), prefs);
}

// ---------------------------------------------------------------------------
// Users Registry — STRICTLY SUPER ADMIN ONLY for global queries
// Regular teachers NEVER query top-level `users` collection or global caches.
// ---------------------------------------------------------------------------
async function readSingleUserStrict(uid: string): Promise<AppUser | null> {
  if (!uid) return null;
  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (snap.exists()) {
        const user = {...(snap.data() as AppUser), id: uid};
        await idbPut(STORE_USERS, user);
        return user;
      }
    } catch {
      // Fallback to single local record
    }
  }
  return await idbGet<AppUser>(STORE_USERS, uid);
}

async function listAllUsersAdminOnly(requester: SessionInfo): Promise<AppUser[]> {
  await assertSuperAdminAsync(requester, false);
  let cloudUsers: AppUser[] = [];
  if (
    isFirebaseConfigured() &&
    (typeof navigator === 'undefined' || navigator.onLine) &&
    isVerifiedSuperAdmin(requester, {requireLiveAuth: true})
  ) {
    try {
      const snap = await getDocs(collection(db, 'users'));
      cloudUsers = snap.docs
        .map((d) => ({...(d.data() as AppUser), id: d.id}))
        .filter((u) => Boolean(u.email));
      for (const u of cloudUsers) {
        await idbPut(STORE_USERS, u);
      }
    } catch {
      // Offline or Firestore rules denied — fall back cleanly to local cache
    }
  }

  const fromIdb = await idbGetAll<AppUser>(STORE_USERS);
  const map = new Map<string, AppUser>();
  for (const u of fromIdb) map.set(u.id, u);
  for (const u of cloudUsers) map.set(u.id, u);
  return Array.from(map.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || ''),
  );
}

async function persistUser(user: AppUser): Promise<void> {
  await idbPut(STORE_USERS, user);
  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await setDoc(doc(db, 'users', user.id), cleanForFirestore(user), {merge: true});
    } catch {
      // Keep local copy safe when offline or if Firestore rules restrict write
    }
  }
}

export async function deleteTeacherUser(requester: SessionInfo, userId: string): Promise<void> {
  await assertSuperAdminAsync(requester, true);
  await idbDelete(STORE_USERS, userId);
  // Purge strictly target user's isolated results, drafts & nibras_{uid}_* keys
  const targetResults = await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, userId);
  for (const r of targetResults) {
    await idbDelete(STORE_RESULTS, r.id);
  }
  await idbDelete(STORE_DRAFTS, userId);
  try {
    (['apiKey', 'geminiModel', 'tab', 'prefs', 'subscription', 'results', 'papers'] as const).forEach((k) => {
      localStorage.removeItem(nibrasKey(userId, k));
    });
  } catch {
    // Ignore storage error
  }

  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const resSnap = await getDocs(collection(db, 'users', userId, 'results'));
      for (const rDoc of resSnap.docs) {
        await deleteDoc(doc(db, 'users', userId, 'results', rDoc.id));
      }
      await deleteDoc(doc(db, 'users', userId, 'papers', 'current'));
      await deleteDoc(doc(db, 'users', userId));
    } catch {
      // Ignore network/rules failure gracefully
    }
  }
}

export async function createTeacherAccount(
  requester: SessionInfo,
  payload: {name: string; schoolName: string; email: string; password: string; expiresAt: string},
): Promise<AppUser> {
  assertSuperAdmin(requester, false);
  const email = payload.email.trim().toLowerCase();
  if (!email || !payload.name.trim() || !payload.password) {
    throw new Error('Name, email/username, and password are required.');
  }
  if (ADMIN_EMAILS.has(email)) {
    throw new Error('This email is reserved for the Super Admin account.');
  }
  const existing = await listAllUsersAdminOnly(requester);
  if (existing.some((u) => u.email.toLowerCase() === email)) {
    throw new Error('An account with this email/username already exists.');
  }
  const passwordHash = await sha256Hex(`alham_salt_v1::${email}::${payload.password}`);
  const user: AppUser = {
    id: createId('usr'),
    role: 'teacher',
    name: payload.name.trim(),
    schoolName: payload.schoolName.trim() || 'Independent Teacher',
    email,
    passwordHash,
    status: 'active',
    expiresAt: payload.expiresAt || '',
    checkedPapersCount: 0,
    createdAt: new Date().toISOString(),
  };
  await persistUser(user);
  return user;
}

export async function updateTeacherAccount(
  requester: SessionInfo,
  userId: string,
  updates: Partial<Pick<AppUser, 'status' | 'expiresAt' | 'name' | 'schoolName'>>,
): Promise<AppUser | null> {
  assertSuperAdmin(requester, false);
  const users = await listAllUsersAdminOnly(requester);
  const target = users.find((u) => u.id === userId);
  if (!target) return null;
  const updated: AppUser = {...target, ...updates};
  await persistUser(updated);
  return updated;
}

export async function resetTeacherPassword(
  requester: SessionInfo,
  userId: string,
  newPassword: string,
): Promise<void> {
  assertSuperAdmin(requester, false);
  if (!newPassword || newPassword.length < 4) {
    throw new Error('Password must be at least 4 characters.');
  }
  const users = await listAllUsersAdminOnly(requester);
  const target = users.find((u) => u.id === userId);
  if (!target) throw new Error('Account not found.');
  const passwordHash = await sha256Hex(`alham_salt_v1::${target.email.toLowerCase()}::${newPassword}`);
  await persistUser({...target, passwordHash});
}

// ---------------------------------------------------------------------------
// Authentication (Dual Login: School/Teacher & Super Admin)
// ---------------------------------------------------------------------------
export function isExpired(expiresAt: string): boolean {
  if (!expiresAt) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const exp = new Date(`${expiresAt}T23:59:59`);
  return !Number.isNaN(exp.getTime()) && exp.getTime() < today.getTime();
}

export async function authenticateAdmin(emailInput: string, passwordInput: string): Promise<SessionInfo> {
  const email = emailInput.trim().toLowerCase();
  if (!ADMIN_EMAILS.has(email)) {
    throw new Error('Invalid Super Admin credentials.');
  }
  const digest = await sha256Hex(passwordInput);
  if (digest !== ADMIN_PASSWORD_DIGEST) {
    throw new Error('Invalid Super Admin credentials.');
  }

  // Also authenticate with Firebase Auth so Firestore security rules recognize
  // request.auth.token.email == 'aw6634760@gmail.com'
  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await signInWithEmailAndPassword(auth, email, passwordInput);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code?: unknown}).code || '')
          : '';
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        try {
          await createUserWithEmailAndPassword(auth, email, passwordInput);
        } catch (createErr) {
          const createCode =
            createErr && typeof createErr === 'object' && 'code' in createErr
              ? String((createErr as {code?: unknown}).code || '')
              : '';
          if (createCode === 'auth/operation-not-allowed') {
            throw new Error(
              'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method so Super Admin can access Cloud Firestore.',
            );
          }
          if (createCode === 'auth/email-already-in-use') {
            throw new Error(
              'This email is already registered in Firebase Auth with a different password (e.g. Google Sign-In). Update or link Email/Password in Firebase Console → Authentication → Users.',
            );
          }
          throw new Error(mapFirebaseAuthError(createErr));
        }
      } else if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Enable Email/Password sign-in in Firebase Console → Authentication → Sign-in method so Super Admin can access Cloud Firestore.',
        );
      } else if (code !== 'auth/network-request-failed') {
        throw new Error(mapFirebaseAuthError(err));
      }
    }
  }

  const session: SessionInfo = {
    userId: ADMIN_USER_ID,
    role: 'admin',
    name: 'Super Admin',
    schoolName: 'Al-Ham Nibras Headquarters',
    email: 'aw6634760@gmail.com',
    authProvider: 'password',
    loginAt: new Date().toISOString(),
  };
  saveSession(session);
  return session;
}

/**
 * Live Firebase Google Sign-In (signInWithPopup + GoogleAuthProvider).
 * Super Admin email (aw6634760@gmail.com) is strictly blocked from Google login
 * and must sign in via Email & Password on the Super Admin tab.
 */
export async function authenticateWithGoogle(): Promise<SessionInfo> {
  let fbUser;
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    fbUser = credential.user;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }

  const email = (fbUser.email || '').trim().toLowerCase();
  if (!email) {
    await firebaseSignOut();
    throw new Error('Could not retrieve email address from your Google account.');
  }

  if (ADMIN_EMAILS.has(email)) {
    await firebaseSignOut();
    throw new Error('Super Admin must sign in using Email & Password on the Super Admin tab.');
  }

  const uid = fbUser.uid;
  const cleanName =
    (fbUser.displayName || '').trim() ||
    email
      .split('@')[0]
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

  let existingUser: AppUser | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      existingUser = {...(snap.data() as AppUser), id: uid};
    }
  } catch {
    // Fallback to local cache if offline
  }

  if (!existingUser) {
    const localUsers = await idbGetAll<AppUser>(STORE_USERS);
    existingUser = localUsers.find((u) => u.id === uid) || null;
  }

  let user: AppUser;
  if (existingUser) {
    if (existingUser.status === 'blocked') {
      await firebaseSignOut();
      throw new Error('This account has been blocked by the Super Admin.');
    }
    user = {
      ...existingUser,
      id: uid,
      email,
      name: existingUser.name || cleanName,
      authProvider: 'google',
    };
  } else {
    user = {
      id: uid,
      role: 'teacher',
      name: cleanName,
      schoolName: 'Google Account Teacher',
      email,
      passwordHash: '',
      authProvider: 'google',
      status: 'active',
      expiresAt: '',
      checkedPapersCount: 0,
      createdAt: new Date().toISOString(),
      subscription: {status: 'none'},
    };
  }

  await persistUser(user);
  purgeTemporaryCaches();
  if (user.subscription) {
    safeWriteLS(nibrasKey(uid, 'subscription'), user.subscription);
  }

  const session: SessionInfo = {
    userId: user.id,
    role: 'teacher',
    name: user.name,
    schoolName: user.schoolName,
    email: user.email,
    authProvider: 'google',
    loginAt: new Date().toISOString(),
  };
  saveSession(session);
  return session;
}

export async function authenticateTeacher(emailInput: string, passwordInput: string): Promise<SessionInfo> {
  const email = emailInput.trim().toLowerCase();
  if (!email || !passwordInput) {
    throw new Error('Enter both email/username and password.');
  }
  if (ADMIN_EMAILS.has(email)) {
    throw new Error('Super Admin must sign in using the Super Admin tab.');
  }
  // Never query global Cloud Firestore `users` collection from an unauthenticated client
  const localUsers = await idbGetAll<AppUser>(STORE_USERS);
  const user = localUsers.find((u) => u.email.toLowerCase() === email && u.role === 'teacher');
  if (!user) {
    throw new Error('No teacher/school account found for this email on this device. Contact Super Admin or use Continue with Google.');
  }
  if (user.status === 'blocked') {
    throw new Error('This account has been blocked by the Super Admin.');
  }
  if (isExpired(user.expiresAt)) {
    throw new Error(`Account validity expired on ${user.expiresAt}. Contact Super Admin to renew.`);
  }
  if (!user.passwordHash) {
    throw new Error('This account uses Google Sign-In. Please click "Continue with Google".');
  }
  const expected = await sha256Hex(`alham_salt_v1::${email}::${passwordInput}`);
  if (expected !== user.passwordHash) {
    throw new Error('Incorrect password. Please try again.');
  }
  purgeTemporaryCaches();
  const session: SessionInfo = {
    userId: user.id,
    role: 'teacher',
    name: user.name,
    schoolName: user.schoolName,
    email: user.email,
    authProvider: 'password',
    loginAt: new Date().toISOString(),
  };
  saveSession(session);
  return session;
}

/**
 * Self-check helper so active teacher sessions respect live block/expiry changes.
 * Strictly reads ONLY `users/{session.userId}` — never queries the global users collection.
 */
export async function verifySessionActive(session: SessionInfo): Promise<{active: boolean; reason?: string}> {
  if (session.role === 'admin') {
    return {active: isVerifiedSuperAdmin(session)};
  }
  const fbUser = isFirebaseConfigured() ? auth.currentUser : null;
  if (session.authProvider === 'google' && fbUser && fbUser.uid !== session.userId) {
    return {active: false, reason: 'Session account changed. Please sign in again.'};
  }
  const found = await readSingleUserStrict(session.userId);
  if (!found) {
    return {active: true}; // Keep offline/freshly authenticated teacher active until synced
  }
  if (found.status === 'blocked') {
    return {active: false, reason: 'Your account has been blocked by the Super Admin.'};
  }
  if (isExpired(found.expiresAt) && found.subscription?.status !== 'pro_active' && found.subscription?.status !== 'trial') {
    return {active: false, reason: `Your account expired on ${found.expiresAt}.`};
  }
  return {active: true};
}

// ---------------------------------------------------------------------------
// Results Storage (100% UID-isolated: IndexedDB ownerId index + nibras_{uid}_results)
// ---------------------------------------------------------------------------
function writeScopedResultsCache(ownerId: string, results: StudentResultFile[]): void {
  safeWriteLS(nibrasKey(ownerId, 'results'), results.slice(0, 120));
}

/**
 * Privacy-isolated query: returns ONLY results belonging to the logged-in user.
 */
export async function getUserResults(session: SessionInfo): Promise<StudentResultFile[]> {
  const uid = session.userId;
  const map = new Map<string, StudentResultFile>();

  const idbOwn = await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, uid);
  for (const r of idbOwn) {
    if (r.ownerId === uid) map.set(r.id, r);
  }

  const cachedOwn = safeReadLS<StudentResultFile[]>(nibrasKey(uid, 'results'), []);
  for (const r of cachedOwn) {
    if (r.ownerId === uid && !map.has(r.id)) map.set(r.id, r);
  }

  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'results'));
      for (const d of snap.docs) {
        const remote = {...(d.data() as StudentResultFile), id: d.id, ownerId: uid};
        map.set(remote.id, remote);
        await idbPut(STORE_RESULTS, remote);
      }
    } catch {
      // Offline or rules restriction — fall back seamlessly to uid-scoped local cache
    }
  }

  const sorted = Array.from(map.values()).sort((a, b) =>
    (b.checkedAt || '').localeCompare(a.checkedAt || ''),
  );
  writeScopedResultsCache(uid, sorted);
  return sorted;
}

/**
 * Saves newly checked student result files strictly under `users/{uid}/results`
 * and updates ONLY `users/{uid}.checkedPapersCount`.
 */
export async function saveCheckedBatchResults(
  session: SessionInfo,
  files: StudentResultFile[],
): Promise<void> {
  if (files.length === 0) return;
  const uid = session.userId;
  for (const file of files) {
    const isolated: StudentResultFile = {
      ...file,
      ownerId: uid,
      teacherName: session.name,
      schoolName: session.schoolName,
    };
    await idbPut(STORE_RESULTS, isolated);
    if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        await setDoc(
          doc(db, 'users', uid, 'results', isolated.id),
          cleanForFirestore(isolated),
        );
      } catch {
        // Keep safely in IndexedDB when offline
      }
    }
  }

  const ownResults = await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, uid);
  const sorted = ownResults
    .filter((r) => r.ownerId === uid)
    .sort((a, b) => (b.checkedAt || '').localeCompare(a.checkedAt || ''));
  writeScopedResultsCache(uid, sorted);

  // Increment teacher's own checked paper count using strictly `users/{uid}`
  if (session.role === 'teacher') {
    const target = await readSingleUserStrict(uid);
    if (target) {
      await persistUser({
        ...target,
        id: uid,
        checkedPapersCount: Math.max((target.checkedPapersCount || 0) + files.length, sorted.length),
      });
    }
  }
}

export async function deleteUserResult(session: SessionInfo, resultId: string): Promise<void> {
  const uid = session.userId;
  const existing = await idbGet<StudentResultFile>(STORE_RESULTS, resultId);
  if (existing && existing.ownerId !== uid) return;
  await idbDelete(STORE_RESULTS, resultId);
  const ownRemaining = (await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, uid))
    .filter((r) => r.ownerId === uid && r.id !== resultId)
    .sort((a, b) => (b.checkedAt || '').localeCompare(a.checkedAt || ''));
  writeScopedResultsCache(uid, ownRemaining);

  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'results', resultId));
    } catch {
      // Ignore offline error
    }
  }
}

export async function clearAllUserResults(session: SessionInfo): Promise<void> {
  const uid = session.userId;
  const ownResults = await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, uid);
  for (const r of ownResults) {
    if (r.ownerId !== uid) continue;
    await idbDelete(STORE_RESULTS, r.id);
    if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        await deleteDoc(doc(db, 'users', uid, 'results', r.id));
      } catch {
        // Ignore offline error
      }
    }
  }
  writeScopedResultsCache(uid, []);
}

// ---------------------------------------------------------------------------
// Payment Settings (Editable by Super Admin — Meezan Raast & WhatsApp Support)
// ---------------------------------------------------------------------------
const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  bankName: 'Meezan Bank (Raast Transfer)',
  accountTitle: 'Official Payment Account',
  accountNumber: '03064275045',
  whatsappNumber: '03034715413',
  updatedAt: '',
};

export function loadPaymentSettings(): PaymentSettings {
  const saved = safeReadLS<Partial<PaymentSettings> | null>(LS_PAYMENT_SETTINGS, null);
  return {
    bankName: saved?.bankName?.trim() || DEFAULT_PAYMENT_SETTINGS.bankName,
    accountTitle: saved?.accountTitle?.trim() || DEFAULT_PAYMENT_SETTINGS.accountTitle,
    accountNumber: saved?.accountNumber?.trim() || DEFAULT_PAYMENT_SETTINGS.accountNumber,
    whatsappNumber: saved?.whatsappNumber?.trim() || DEFAULT_PAYMENT_SETTINGS.whatsappNumber,
    updatedAt: saved?.updatedAt || '',
  };
}

export async function fetchPaymentSettingsLive(): Promise<PaymentSettings> {
  const fallback = loadPaymentSettings();
  if (!isFirebaseConfigured() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return fallback;
  }
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'payment'));
    if (snap.exists()) {
      const data = snap.data() as Partial<PaymentSettings>;
      const merged: PaymentSettings = {
        bankName: data.bankName?.trim() || DEFAULT_PAYMENT_SETTINGS.bankName,
        accountTitle: data.accountTitle?.trim() || DEFAULT_PAYMENT_SETTINGS.accountTitle,
        accountNumber: data.accountNumber?.trim() || DEFAULT_PAYMENT_SETTINGS.accountNumber,
        whatsappNumber: data.whatsappNumber?.trim() || DEFAULT_PAYMENT_SETTINGS.whatsappNumber,
        updatedAt: data.updatedAt || '',
      };
      safeWriteLS(LS_PAYMENT_SETTINGS, merged);
      return merged;
    }
  } catch {
    // Fallback to local cache cleanly
  }
  return fallback;
}

export function savePaymentSettings(
  requester: SessionInfo,
  updates: Pick<PaymentSettings, 'accountTitle' | 'accountNumber' | 'whatsappNumber'>,
): PaymentSettings {
  assertSuperAdmin(requester, false);
  const next: PaymentSettings = {
    bankName: 'Meezan Bank (Raast Transfer)',
    accountTitle: updates.accountTitle.trim() || 'Official Payment Account',
    accountNumber: updates.accountNumber.trim() || DEFAULT_PAYMENT_SETTINGS.accountNumber,
    whatsappNumber: updates.whatsappNumber.trim() || DEFAULT_PAYMENT_SETTINGS.whatsappNumber,
    updatedAt: new Date().toISOString(),
  };
  safeWriteLS(LS_PAYMENT_SETTINGS, next);
  return next;
}

export async function savePaymentSettingsLive(
  requester: SessionInfo,
  updates: Pick<PaymentSettings, 'accountTitle' | 'accountNumber' | 'whatsappNumber'>,
): Promise<{settings: PaymentSettings; syncedToCloud: boolean}> {
  await assertSuperAdminAsync(requester, true);
  const settings = savePaymentSettings(requester, updates);
  if (!isFirebaseConfigured() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return {settings, syncedToCloud: false};
  }
  try {
    await setDoc(doc(db, 'app_settings', 'payment'), cleanForFirestore(settings), {merge: true});
    return {settings, syncedToCloud: true};
  } catch {
    return {settings, syncedToCloud: false};
  }
}

// ---------------------------------------------------------------------------
// Subscription Persistence & Anti-Abuse Device Lock Registry
// ---------------------------------------------------------------------------
export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(LS_DEVICE_ID);
    if (existing && existing.trim().length > 6) return existing.trim();
    const generated = createId('dev');
    localStorage.setItem(LS_DEVICE_ID, generated);
    return generated;
  } catch {
    return 'dev_fallback';
  }
}

export function hasDeviceClaimedTrial(deviceId: string): boolean {
  const registry = safeReadLS<Record<string, {userId: string; claimedAt: string}>>(LS_CLAIMED_TRIALS, {});
  return Boolean(registry[deviceId]);
}

export async function hasDeviceClaimedTrialLive(deviceId: string): Promise<boolean> {
  if (hasDeviceClaimedTrial(deviceId)) return true;
  if (!isFirebaseConfigured() || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }
  try {
    const snap = await getDoc(doc(db, 'claimed_trial_devices', deviceId));
    if (snap.exists()) {
      const data = snap.data() as {userId?: string; claimedAt?: string};
      recordDeviceTrialClaim(deviceId, data.userId || 'claimed');
      return true;
    }
  } catch {
    // Fallback to local registry
  }
  return false;
}

function recordDeviceTrialClaim(deviceId: string, userId: string): void {
  const registry = safeReadLS<Record<string, {userId: string; claimedAt: string}>>(LS_CLAIMED_TRIALS, {});
  registry[deviceId] = {userId, claimedAt: new Date().toISOString()};
  safeWriteLS(LS_CLAIMED_TRIALS, registry);
}

export function getSubscriptionRemainingDays(sub: SubscriptionInfo | null | undefined): number {
  if (!sub || !sub.expiresAt) return 0;
  const end = new Date(sub.expiresAt).getTime();
  if (Number.isNaN(end)) return 0;
  const diff = end - Date.now();
  return diff <= 0 ? 0 : Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function isSubscriptionActive(sub: SubscriptionInfo | null | undefined): boolean {
  if (!sub) return false;
  if (sub.status !== 'trial' && sub.status !== 'pro_active') return false;
  if (!sub.expiresAt) return false;
  const end = new Date(sub.expiresAt).getTime();
  return !Number.isNaN(end) && end > Date.now();
}

export async function loadUserSubscription(userId: string): Promise<SubscriptionInfo> {
  let cloudUser: AppUser | null = null;
  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const snap = await getDoc(doc(db, 'users', userId));
      if (snap.exists()) {
        cloudUser = {...(snap.data() as AppUser), id: userId};
        await idbPut(STORE_USERS, cloudUser);
      }
    } catch {
      // Fallback to local cache when offline
    }
  }

  const user = cloudUser || (await idbGet<AppUser>(STORE_USERS, userId));
  const raw: SubscriptionInfo =
    user?.subscription ||
    safeReadLS<SubscriptionInfo | null>(nibrasKey(userId, 'subscription'), null) ||
    safeReadLS<SubscriptionInfo>(`${LS_SUB_PREFIX}${userId}`, {status: 'none'});

  safeWriteLS(nibrasKey(userId, 'subscription'), raw);

  // Auto-mark expired when timestamp passes
  if ((raw.status === 'trial' || raw.status === 'pro_active') && raw.expiresAt) {
    const end = new Date(raw.expiresAt).getTime();
    if (!Number.isNaN(end) && end <= Date.now()) {
      const expired: SubscriptionInfo = {...raw, status: 'expired'};
      safeWriteLS(nibrasKey(userId, 'subscription'), expired);
      if (user) {
        await persistUser({...user, subscription: expired});
      }
      return expired;
    }
  }
  return raw;
}

export function loadUserSubscriptionSync(userId: string): SubscriptionInfo {
  const raw =
    safeReadLS<SubscriptionInfo | null>(nibrasKey(userId, 'subscription'), null) ||
    safeReadLS<SubscriptionInfo>(`${LS_SUB_PREFIX}${userId}`, {status: 'none'});
  if ((raw.status === 'trial' || raw.status === 'pro_active') && raw.expiresAt) {
    const end = new Date(raw.expiresAt).getTime();
    if (!Number.isNaN(end) && end <= Date.now()) {
      return {...raw, status: 'expired'};
    }
  }
  return raw;
}

export async function activateFreeTrial(session: SessionInfo): Promise<SubscriptionInfo> {
  const deviceId = getDeviceId();
  const registry = safeReadLS<Record<string, {userId: string; claimedAt: string}>>(LS_CLAIMED_TRIALS, {});
  const existingLocal = registry[deviceId];
  if (existingLocal && existingLocal.userId !== session.userId) {
    throw new Error(
      'This device has already claimed its 1-Week Free Trial. Please submit a 1-Month Pro payment screenshot to continue.',
    );
  }

  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const deviceSnap = await getDoc(doc(db, 'claimed_trial_devices', deviceId));
      if (deviceSnap.exists()) {
        const d = deviceSnap.data() as {userId?: string};
        if (d.userId && d.userId !== session.userId) {
          recordDeviceTrialClaim(deviceId, d.userId);
          throw new Error(
            'This device has already claimed its 1-Week Free Trial. Please submit a 1-Month Pro payment screenshot to continue.',
          );
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('already claimed')) {
        throw err;
      }
    }
  }

  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const sub: SubscriptionInfo = {
    status: 'trial',
    planName: 'trial',
    startedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    deviceId,
  };
  recordDeviceTrialClaim(deviceId, session.userId);
  safeWriteLS(nibrasKey(session.userId, 'subscription'), sub);

  if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await setDoc(doc(db, 'claimed_trial_devices', deviceId), {
        userId: session.userId,
        claimedAt: now.toISOString(),
      });
    } catch {
      // Keep local claim intact
    }
  }

  // Strictly read/write ONLY users/{session.userId} (never list global users)
  const user = await readSingleUserStrict(session.userId);
  if (user) {
    await persistUser({...user, id: session.userId, subscription: sub});
  } else if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await setDoc(
        doc(db, 'users', session.userId),
        cleanForFirestore({
          id: session.userId,
          role: session.role,
          name: session.name,
          schoolName: session.schoolName,
          email: session.email,
          subscription: sub,
        }),
        {merge: true},
      );
    } catch {
      // Ignore offline error
    }
  }
  return sub;
}

export async function submitPaymentScreenshot(
  session: SessionInfo,
  screenshotDataUrl: string,
): Promise<SubscriptionInfo> {
  if (!screenshotDataUrl || !screenshotDataUrl.startsWith('data:image/')) {
    throw new Error('Please upload a valid payment screenshot image.');
  }
  const current = await loadUserSubscription(session.userId);
  const sub: SubscriptionInfo = {
    ...current,
    status: 'pending_verification',
    planName: 'pro',
    paymentScreenshot: screenshotDataUrl,
    paymentSubmittedAt: new Date().toISOString(),
  };
  safeWriteLS(nibrasKey(session.userId, 'subscription'), sub);

  // Strictly read/write ONLY users/{session.userId}
  const user = await readSingleUserStrict(session.userId);
  if (user) {
    await persistUser({...user, id: session.userId, subscription: sub});
  } else if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      await setDoc(
        doc(db, 'users', session.userId),
        cleanForFirestore({
          id: session.userId,
          role: session.role,
          name: session.name,
          schoolName: session.schoolName,
          email: session.email,
          status: 'active',
          subscription: sub,
        }),
        {merge: true},
      );
    } catch {
      // Ignore offline error
    }
  }
  return sub;
}

export async function adminActivateProPlan(
  requester: SessionInfo,
  targetUserId: string,
): Promise<AppUser | null> {
  await assertSuperAdminAsync(requester, true);
  const users = await listAllUsersAdminOnly(requester);
  const target = users.find((u) => u.id === targetUserId);
  if (!target) return null;

  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const expiresDateOnly = expires.toISOString().slice(0, 10);
  const nextSub: SubscriptionInfo = {
    ...(target.subscription || {status: 'pro_active'}),
    status: 'pro_active',
    planName: 'pro',
    startedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    verifiedAt: now.toISOString(),
  };
  safeWriteLS(nibrasKey(targetUserId, 'subscription'), nextSub);
  const updated: AppUser = {
    ...target,
    status: 'active',
    expiresAt: expiresDateOnly,
    subscription: nextSub,
  };
  await persistUser(updated);
  return updated;
}

/**
 * Super Admin ONLY: exact numeric checked-paper counts per registered user.
 * Strictly guarded by `auth.currentUser?.email === 'aw6634760@gmail.com'`.
 */
export async function adminListUsersWithExactCounts(
  requester: SessionInfo,
): Promise<Array<AppUser & {exactCheckedPapers: number}>> {
  await assertSuperAdminAsync(requester, true);
  const [users, allResults] = await Promise.all([
    listAllUsersAdminOnly(requester),
    idbGetAll<StudentResultFile>(STORE_RESULTS),
  ]);
  const countMap = new Map<string, number>();
  for (const r of allResults) {
    countMap.set(r.ownerId, (countMap.get(r.ownerId) || 0) + 1);
  }
  return users.map((u) => ({
    ...u,
    exactCheckedPapers: Math.max(countMap.get(u.id) || 0, u.checkedPapersCount || 0),
  }));
}

export async function getAdminOwnCheckedCount(requester: SessionInfo): Promise<number> {
  assertSuperAdmin(requester, false);
  const own = await idbGetAllByOwner<StudentResultFile>(STORE_RESULTS, ADMIN_USER_ID);
  return own.filter((r) => r.ownerId === ADMIN_USER_ID).length;
}

// ---------------------------------------------------------------------------
// In-progress workspace draft persistence (strictly UID-scoped in IDB + LS + Firestore rubric)
// ---------------------------------------------------------------------------
export async function loadTeacherDraft(ownerId: string): Promise<TeacherDraftState> {
  const prefs = loadQuickPrefs(ownerId);
  const stored = await idbGet<TeacherDraftState>(STORE_DRAFTS, ownerId);
  const scopedPaper = safeReadLS<TeacherDraftState['questionPaper']>(nibrasKey(ownerId, 'papers'), null);
  if (stored && stored.ownerId === ownerId) {
    return {
      ...stored,
      subject: stored.subject || prefs.subject,
      checkingMode: stored.checkingMode || prefs.checkingMode,
      questionPaper: stored.questionPaper || scopedPaper || null,
      paperImages: Array.isArray(stored.paperImages) ? stored.paperImages : [],
      mcqKeys: Array.isArray(stored.mcqKeys) ? stored.mcqKeys : [],
      sheets: Array.isArray(stored.sheets) ? stored.sheets : [],
      latestBatchResults: Array.isArray(stored.latestBatchResults)
        ? stored.latestBatchResults.filter((r) => r.ownerId === ownerId)
        : [],
    };
  }
  return {
    ownerId,
    subject: prefs.subject,
    checkingMode: prefs.checkingMode,
    questionPaper: scopedPaper || null,
    paperTextInput: '',
    paperImages: [],
    mcqKeys: [],
    sheets: [],
    latestBatchResults: [],
    updatedAt: new Date().toISOString(),
  };
}

export async function saveTeacherDraft(draft: TeacherDraftState): Promise<void> {
  if (!draft.ownerId) return;
  saveQuickPrefs(draft.ownerId, {
    subject: draft.subject,
    checkingMode: draft.checkingMode,
  });
  const sanitizedDraft: TeacherDraftState = {
    ...draft,
    latestBatchResults: (draft.latestBatchResults || []).filter((r) => r.ownerId === draft.ownerId),
    updatedAt: new Date().toISOString(),
  };
  await idbPut(STORE_DRAFTS, sanitizedDraft);

  // Store compact structured paper rubric strictly under nibras_{uid}_papers & users/{uid}/papers/current
  if (draft.questionPaper) {
    const compactPaper = {
      subject: draft.questionPaper.subject,
      paperTitle: draft.questionPaper.paperTitle,
      detectedMedium: draft.questionPaper.detectedMedium,
      totalMarks: draft.questionPaper.totalMarks,
      questions: draft.questionPaper.questions,
      sourceText: draft.questionPaper.sourceText,
      extractedAt: draft.questionPaper.extractedAt,
    };
    safeWriteLS(nibrasKey(draft.ownerId, 'papers'), compactPaper);
    if (isFirebaseConfigured() && (typeof navigator === 'undefined' || navigator.onLine)) {
      try {
        await setDoc(
          doc(db, 'users', draft.ownerId, 'papers', 'current'),
          cleanForFirestore(compactPaper),
          {merge: true},
        );
      } catch {
        // Offline safe
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Self-contained SHA-256 verification helper for initial admin password hash
// (no plaintext password stored anywhere in code)
// ---------------------------------------------------------------------------
export {ADMIN_EMAILS};
