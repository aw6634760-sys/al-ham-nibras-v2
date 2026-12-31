export type UserRole = 'teacher' | 'admin';

export type WorkspaceTab = 'admin' | 'setup' | 'checking' | 'results';

export type CheckingMode = 'strict' | 'fair';

export type DetectedMedium = 'Urdu' | 'English';

export const SUBJECTS = [
  'English',
  'Urdu',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Islamiat',
  'Pakistan Studies',
  'Computer Science',
  'General Science',
  'Other',
] as const;

export type Subject = (typeof SUBJECTS)[number];

export type SubscriptionStatus =
  | 'none'
  | 'trial'
  | 'pro_active'
  | 'pending_verification'
  | 'expired';

export interface SubscriptionInfo {
  status: SubscriptionStatus;
  planName?: 'trial' | 'pro';
  startedAt?: string;
  expiresAt?: string;
  deviceId?: string;
  paymentScreenshot?: string; // compressed JPEG data URL
  paymentSubmittedAt?: string;
  verifiedAt?: string;
}

export interface PaymentSettings {
  bankName: string;
  accountTitle: string;
  accountNumber: string;
  whatsappNumber: string;
  updatedAt: string;
}

export interface AppUser {
  id: string;
  role: UserRole;
  name: string;
  schoolName: string;
  email: string;
  passwordHash: string;
  authProvider?: 'password' | 'google';
  status: 'active' | 'blocked';
  expiresAt: string; // ISO date string YYYY-MM-DD or ''
  checkedPapersCount: number;
  createdAt: string;
  subscription?: SubscriptionInfo;
}

export interface SessionInfo {
  userId: string;
  role: UserRole;
  name: string;
  schoolName: string;
  email: string;
  authProvider?: 'password' | 'google';
  loginAt: string;
}

export interface ExtractedQuestion {
  questionNumber: string;
  maxMarks: number;
  focus: string;
}

export interface QuestionPaperData {
  subject: Subject;
  paperTitle: string;
  detectedMedium: DetectedMedium;
  totalMarks: number;
  questions: ExtractedQuestion[];
  sourceText: string;
  sourceImages: string[]; // compressed data URLs
  extractedAt: string;
  elapsedMs?: number;
}

export interface UploadedSheet {
  id: string;
  sheetNumber: number;
  dataUrl: string; // compressed JPEG data URL (~150-250KB)
  sizeBytes: number;
  source: 'camera' | 'auto-scan' | 'upload';
  addedAt: string;
}

export type SheetFormat = 'e-sheet' | 'plain';

export interface SolvedMcqKey {
  id: string;
  paperCode: string; // 4-digit code (e.g., "1978") for Board E-Sheet, or "" for default Plain Paper key
  label?: string;
  images: string[]; // compressed data URLs
  text: string; // optional typed/pasted key (e.g. "1:A, 2:B, 3:C")
  answerKey?: Record<string, string>; // verified { "1": "A", "2": "B" } map from Phase 1 tick/circle extraction or manual edits
  marksPerMcq: number;
  addedAt: string;
}

export type McqStatus = 'Correct' | 'Wrong' | 'Double Marked / Invalid' | 'Unattempted';

export interface GradedMcqItem {
  questionNumber: string;
  studentOption: string; // e.g., "A", "B, C", "Cut/Overwrite", ""
  correctOption: string; // e.g., "A"
  status: McqStatus;
  marksAwarded: number;
  maxMarks: number;
  reason: string;
}

export interface GradedQuestion {
  questionNumber: string;
  marksAwarded: number;
  maxMarks: number;
  remarks: string; // strictly 2-3 short lines
  section?: 'MCQ' | 'Subjective';
  status?: string;
}

export interface StudentResultFile {
  id: string;
  batchId: string;
  ownerId: string;
  teacherName: string;
  schoolName: string;
  subject: Subject;
  paperTitle: string;
  detectedMedium: DetectedMedium;
  checkingMode: CheckingMode;
  studentName: string;
  rollNumber: string;
  sheetNumbers: number[];
  sheetFormat?: SheetFormat;
  paperCode?: string; // 4-digit code for Board E-Sheet; "" for Plain Paper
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
  checkedAt: string;
  elapsedMs?: number;
}

export interface TeacherDraftState {
  ownerId: string;
  subject: Subject;
  checkingMode: CheckingMode;
  questionPaper: QuestionPaperData | null;
  paperTextInput: string;
  paperImages: string[];
  mcqKeys?: SolvedMcqKey[];
  sheets: UploadedSheet[];
  latestBatchResults: StudentResultFile[];
  updatedAt: string;
}
