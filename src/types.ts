export type UserRole = 'student' | 'faculty' | 'admin';

export interface FacultyCredentialInfo {
  credentialId: string;
  keyStatus: 'active' | 'revoked';
  issuedAt: string;
  revokedAt: string | null;
  lastLoginAt: string | null;
}

export interface AuthUser {
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  department: string | null;
  batchId?: string | null;
  registrationNumber?: string | null;
  section?: string | null;
  entryType?: 'regular' | 'lateral' | null;
  year?: number | null;
  semester?: number | null;
  expertise?: string | null;
  mustChangePassword: boolean;
  credentialInfo?: FacultyCredentialInfo | null;
}

export interface AdminOverview {
  students: number;
  studentsPendingReset: number;
  faculty: number;
  activeFacultyKeys: number;
  revokedFacultyKeys: number;
  activeSessions: number;
  failedLogins24h: number;
  pendingLeaves: number;
}

export interface StudentRecord {
  studentId: string;
  studentName: string;
  collegeEmail: string;
  department: string;
  year: number;
  semester: number;
  batchId: string;
  registrationNumber: string;
  section: string;
  entryType: 'regular' | 'lateral';
  mustChangePassword: boolean;
  accountStatus: 'active' | 'deactivated';
  createdAt: string;
  updatedAt: string;
}

export interface SectionSummary {
  department: string;
  year: number;
  section: string;
  regularCount: number;
  regularCapacity: number;
  lateralCount: number;
  lateralCapacity: number;
  totalCount: number;
  totalCapacity: number;
  regularRemaining: number;
  lateralRemaining: number;
}

export interface FacultyRecord {
  facultyId: string;
  facultyName: string;
  collegeEmail: string;
  department: string;
  expertise: string;
  accountStatus: 'active' | 'deactivated';
  createdAt: string;
  activeSessions: number;
  credential: {
    credentialId: string;
    keyStatus: 'active' | 'revoked';
    issuedAt: string;
    revokedAt: string | null;
    issuedByAdminId: string;
    lastLoginAt: string | null;
  } | null;
}

export interface SessionRecord {
  sessionId: string;
  sessionPreview: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  department: string | null;
  credentialId: string | null;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface AuthLogRecord {
  log_id: string;
  user_id: string | null;
  user_email: string;
  user_role: string;
  action: string;
  timestamp: string;
  status: 'success' | 'failure' | 'blocked' | 'revoked';
  details: string;
}

export interface AuditLogRecord {
  log_id: string;
  admin_id: string;
  target_user_id: string;
  target_role: string;
  action: string;
  timestamp: string;
  description: string;
}

export interface FacultyEmailOption {
  name: string;
  email: string;
  department: string;
}

export interface RoomRecord {
  room_id: string;
  room_name: string;
  room_type: 'Lecture Hall' | 'Lab' | 'Seminar Room';
  capacity: number;
  suitable_for: string;
  department: string;
  status: 'available' | 'maintenance' | 'interrupted';
}

export interface AlternateRoomSuggestion extends RoomRecord {
  fitScore: number;
  suitabilityNote: string;
}

export interface TimetableSlot {
  slot_id: string;
  department: string;
  year: number;
  semester: number;
  batch_id: string;
  day_of_week: string;
  start_time: string;
  end_time: string;
  course_code: string;
  course_name: string;
  room: string;
  faculty_id: string;
  faculty_name: string;
  original_faculty_id?: string | null;
  original_faculty_name?: string | null;
  slot_type: 'Lecture' | 'Lab' | 'Seminar';
  status: 'scheduled' | 'substituted' | 'cancelled' | 'interrupted';
  class_size: number;
  lab_requirement?: string | null;
  interruption_reason?: string | null;
  room_capacity?: number | null;
  room_suitable_for?: string | null;
  room_type?: string | null;
  has_conflict?: boolean;
  conflict_reasons?: string[];
  suggested_alternates?: AlternateRoomSuggestion[];
  split_recommended?: boolean;
}

export interface LabSplitSide {
  label: string;
  batchSuffix: string;
  suggestedBatchId: string;
  suggestedCourseCode: string;
  courseName: string;
  classSize: number;
  room: RoomRecord | null;
  roomSuitabilityNote: string;
  faculty: SubstituteRecommendation | null;
}

export interface LabSplitPlan {
  singleLabAvailable: boolean;
  singleLabOptions: AlternateRoomSuggestion[];
  needsSplit: boolean;
  canSplit: boolean;
  isCompoundLab: boolean;
  totalClassSize: number;
  reason: string;
  batch1: LabSplitSide;
  batch2: LabSplitSide;
  availableRooms: RoomRecord[];
  availableFaculty: SubstituteRecommendation[];
}

export interface SubstituteRecommendation {
  faculty_id: string;
  faculty_name: string;
  department: string;
  expertise: string;
  isAvailable: boolean;
  conflictNote: string | null;
  assignedClasses: number;
  subClasses: number;
  totalWorkload: number;
  matchedTopics: string[];
  subjectScore: number;
  workloadScore: number;
  compatibilityScore: number;
  aiReason: string;
}

export type LeaveCategory = 'sick' | 'casual' | 'emergency';

export interface LeaveRequestRecord {
  leave_id: string;
  faculty_id: string;
  faculty_name: string;
  department: string;
  leave_date: string;
  leave_category: LeaveCategory;
  reason: string;
  affected_slot_id: string | null;
  course_code?: string | null;
  course_name?: string | null;
  day_of_week?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  room?: string | null;
  batch_id?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by_admin_id: string | null;
  approval_source?: 'manual' | 'ai_default';
  ai_note?: string | null;
  recommended_substitutes?: SubstituteRecommendation[];
  created_at: string;
  updated_at: string;
}

export interface SubstitutionRecord {
  sub_id: string;
  leave_id: string | null;
  slot_id: string;
  original_faculty_id: string;
  original_faculty_name: string;
  substitute_faculty_id: string;
  substitute_faculty_name: string;
  sub_date: string;
  department: string;
  batch_id: string;
  course_code: string;
  course_name: string;
  time_window: string;
  room: string;
  status: string;
  compatibility_score?: number | null;
  subject_match_score?: number | null;
  workload_score?: number | null;
  ai_reason?: string | null;
  created_at: string;
}

export interface NotificationRecord {
  notification_id: string;
  recipient_id: string | null;
  recipient_role: string;
  department: string | null;
  category: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface FacultyHistoryResponse {
  credentials: Array<{
    credential_id: string;
    key_status: string;
    issued_at: string;
    revoked_at: string | null;
    issued_by_admin_id: string;
    last_login_at: string | null;
  }>;
  authHistory: Array<{
    log_id: string;
    action: string;
    timestamp: string;
    status: string;
    details: string;
  }>;
}
