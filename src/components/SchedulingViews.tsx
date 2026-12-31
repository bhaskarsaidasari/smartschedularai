import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  List,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Split,
  UserCheck,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, formatDateOnly, formatDateTime } from '../lib/api';
import { ScheduleTimers } from './ScheduleTimers';
import type {
  AlternateRoomSuggestion,
  AuthUser,
  LabSplitPlan,
  LeaveCategory,
  LeaveRequestRecord,
  NotificationRecord,
  RoomRecord,
  SubstituteRecommendation,
  SubstitutionRecord,
  TimetableSlot,
} from '../types';

const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical', 'Civil'] as const;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

interface FacultyOption {
  faculty_id: string;
  faculty_name: string;
  department: string;
  expertise: string;
}

export function TimetableView({ user, onChanged }: { user: AuthUser; onChanged?: () => void }) {
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [deptFilter, setDeptFilter] = useState('all');
  const [slotTypeFilter, setSlotTypeFilter] = useState<'all' | 'Lecture' | 'Lab' | 'Seminar'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'weekly' | 'list'>('weekly');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showGenerate, setShowGenerate] = useState(false);
  const [interruptTarget, setInterruptTarget] = useState<TimetableSlot | null>(null);
  const [interruptReason, setInterruptReason] = useState('');
  const [facultyOptions, setFacultyOptions] = useState<FacultyOption[]>([]);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // AI substitute recommendations modal
  const [subModalSlot, setSubModalSlot] = useState<TimetableSlot | null>(null);
  const [subCandidates, setSubCandidates] = useState<SubstituteRecommendation[]>([]);
  const [subLoading, setSubLoading] = useState(false);
  const [subApplyingId, setSubApplyingId] = useState<string | null>(null);

  // Parallel 2-batch lab split modal state
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [splitLoading, setSplitLoading] = useState(false);
  const [splitSubmitting, setSplitSubmitting] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitPlan, setSplitPlan] = useState<LabSplitPlan | null>(null);
  const [splitCtx, setSplitCtx] = useState<{
    slotId: string | null;
    department: string;
    year: number;
    semester: number;
    baseBatchId: string;
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    courseCode: string;
    courseName: string;
    labRequirement: string | null;
    classSize: number;
    primaryFacultyId: string | null;
  } | null>(null);
  const [splitLabAName, setSplitLabAName] = useState('');
  const [splitLabBName, setSplitLabBName] = useState('');
  const [splitCode1, setSplitCode1] = useState('');
  const [splitCode2, setSplitCode2] = useState('');
  const [splitSize1, setSplitSize1] = useState(30);
  const [splitSize2, setSplitSize2] = useState(30);
  const [splitRoom1, setSplitRoom1] = useState('');
  const [splitRoom2, setSplitRoom2] = useState('');
  const [splitFac1, setSplitFac1] = useState('');
  const [splitFac2, setSplitFac2] = useState('');

  // Add slot state
  const [courseCode, setCourseCode] = useState('');
  const [courseName, setCourseName] = useState('');
  const [department, setDepartment] = useState('Computer Science');
  const [year, setYear] = useState('3');
  const [semester, setSemester] = useState('5');
  const [batchId, setBatchId] = useState('Sec-A');
  const [dayOfWeek, setDayOfWeek] = useState('Monday');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [room, setRoom] = useState('Hall A-204');
  const [facultyId, setFacultyId] = useState('');
  const [slotType, setSlotType] = useState<'Lecture' | 'Lab' | 'Seminar'>('Lecture');
  const [classSize, setClassSize] = useState('60');
  const [labRequirement, setLabRequirement] = useState('');
  const [liveCheck, setLiveCheck] = useState<{
    hasConflict: boolean;
    reasons: string[];
    alternates: AlternateRoomSuggestion[];
  } | null>(null);

  // Generate timetable state
  const [genDept, setGenDept] = useState('Computer Science');
  const [genBatch, setGenBatch] = useState('Sec-B');
  const [genYear, setGenYear] = useState('2');
  const [genSemester, setGenSemester] = useState('4');
  const [genClassSize, setGenClassSize] = useState('55');
  const [genLabSize, setGenLabSize] = useState('38');
  const [generating, setGenerating] = useState(false);

  const loadSlots = useCallback(async () => {
    setLoading(true);
    try {
      const qs =
        user.userRole === 'admin' && deptFilter !== 'all'
          ? `?department=${encodeURIComponent(deptFilter)}`
          : '';
      const ttRes = await apiRequest<{ slots: TimetableSlot[] }>(`/api/timetable${qs}`);
      setSlots(ttRes.slots);
      if (user.userRole !== 'student') {
        const rmRes = await apiRequest<{ rooms: RoomRecord[] }>('/api/rooms');
        setRooms(rmRes.rooms);
        if (rmRes.rooms.length > 0 && !room) {
          setRoom(rmRes.rooms[0].room_name);
        }
      } else {
        setRooms([]);
      }
      if (user.userRole === 'admin') {
        const dir = await apiRequest<{ faculty: FacultyOption[] }>('/api/faculty-directory');
        setFacultyOptions(dir.faculty);
        if (dir.faculty.length > 0 && !facultyId) {
          setFacultyId(dir.faculty[0].faculty_id);
        }
      }
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to load timetable.' });
    } finally {
      setLoading(false);
    }
  }, [deptFilter, facultyId, room, user.userRole]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  async function runConflictCheck() {
    setLiveCheck(null);
    try {
      const res = await apiRequest<{
        hasConflict: boolean;
        reasons: string[];
        alternates: AlternateRoomSuggestion[];
      }>('/api/timetable/check-conflict', {
        method: 'POST',
        body: JSON.stringify({
          dayOfWeek,
          startTime,
          endTime,
          room,
          facultyId: facultyId || undefined,
          slotType,
          classSize: Number(classSize) || 1,
          labRequirement: slotType === 'Lab' ? labRequirement || courseName : null,
          courseName,
          department,
        }),
      });
      setLiveCheck(res);
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Conflict check failed.' });
    }
  }

  async function handleAddSlot(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setLiveCheck(null);
    try {
      await apiRequest('/api/timetable', {
        method: 'POST',
        body: JSON.stringify({
          department,
          year: Number(year),
          semester: Number(semester),
          batchId,
          dayOfWeek,
          startTime,
          endTime,
          courseCode,
          courseName,
          room,
          facultyId,
          slotType,
          classSize: Number(classSize),
          labRequirement: slotType === 'Lab' ? labRequirement || courseName : null,
        }),
      });
      setShowAdd(false);
      setCourseCode('');
      setCourseName('');
      setLabRequirement('');
      setNotice({ kind: 'ok', text: 'Class/lab scheduled without conflicts.' });
      await loadSlots();
      onChanged?.();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to schedule class.';
      setNotice({ kind: 'error', text: message });
      // Also run live check so alternate room buttons appear immediately inside the modal
      await runConflictCheck();
    }
  }

  async function handleReportInterruption(e: React.FormEvent) {
    e.preventDefault();
    if (!interruptTarget) return;
    setNotice(null);
    try {
      const res = await apiRequest<{ alternates: AlternateRoomSuggestion[] }>(
        `/api/timetable/${interruptTarget.slot_id}/interrupt`,
        { method: 'POST', body: JSON.stringify({ reason: interruptReason }) },
      );
      setInterruptTarget(null);
      setInterruptReason('');
      setNotice({
        kind: 'ok',
        text: `${interruptTarget.course_code} marked interrupted. Found ${res.alternates.length} compatible alternate room(s) for ${interruptTarget.class_size} students.`,
      });
      await loadSlots();
      onChanged?.();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to mark interrupted.' });
    }
  }

  async function handleReassignRoom(slot: TimetableSlot, newRoomName: string) {
    setNotice(null);
    try {
      await apiRequest(`/api/timetable/${slot.slot_id}/reassign-room`, {
        method: 'PATCH',
        body: JSON.stringify({ newRoomName }),
      });
      setNotice({
        kind: 'ok',
        text: `${slot.course_code} moved to ${newRoomName} (sufficient size & compatibility verified).`,
      });
      await loadSlots();
      onChanged?.();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to relocate class.' });
    }
  }

  async function handleGenerateTimetable(e: React.FormEvent) {
    e.preventDefault();
    setGenerating(true);
    setNotice(null);
    try {
      const res = await apiRequest<{
        created: Array<{ slotId: string; courseCode: string; room: string; day: string; time: string; size: number }>;
        skipped: string[];
      }>('/api/timetable/generate', {
        method: 'POST',
        body: JSON.stringify({
          department: genDept,
          batchId: genBatch,
          year: Number(genYear),
          semester: Number(genSemester),
          classSize: Number(genClassSize),
          labSize: Number(genLabSize),
        }),
      });
      setShowGenerate(false);
      setNotice({
        kind: 'ok',
        text: `Generated ${res.created.length} conflict-free slot(s) for ${genBatch.toUpperCase()}.${
          res.skipped.length > 0 ? ` Unplaced: ${res.skipped.join(', ')}.` : ''
        }`,
      });
      await loadSlots();
      onChanged?.();
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Generation failed.' });
    } finally {
      setGenerating(false);
    }
  }

  async function openAiSubstituteModal(slot: TimetableSlot) {
    setSubModalSlot(slot);
    setSubCandidates([]);
    setSubLoading(true);
    try {
      const res = await apiRequest<{ candidates: SubstituteRecommendation[] }>(
        `/api/substitutions/recommendations?slotId=${encodeURIComponent(slot.slot_id)}`,
      );
      setSubCandidates(res.candidates);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load substitute recommendations.',
      });
      setSubModalSlot(null);
    } finally {
      setSubLoading(false);
    }
  }

  async function applySubstitute(slot: TimetableSlot, candidate: SubstituteRecommendation) {
    setSubApplyingId(candidate.faculty_id);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        substituteName: string;
        match: SubstituteRecommendation | null;
      }>('/api/substitutions/apply', {
        method: 'POST',
        body: JSON.stringify({
          slotId: slot.slot_id,
          substituteFacultyId: candidate.faculty_id,
        }),
      });
      setSubModalSlot(null);
      setNotice({
        kind: 'ok',
        text: `${slot.course_code} updated on timetable: ${res.substituteName} assigned (${res.match?.compatibilityScore ?? candidate.compatibilityScore}% match).`,
      });
      await loadSlots();
      onChanged?.();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to assign substitute faculty.',
      });
    } finally {
      setSubApplyingId(null);
    }
  }

  async function requestSplitPlan(
    ctx: NonNullable<typeof splitCtx>,
    labAOverride?: string,
    labBOverride?: string,
  ) {
    setSplitLoading(true);
    setSplitError(null);
    try {
      const plan = await apiRequest<LabSplitPlan>('/api/timetable/plan-split', {
        method: 'POST',
        body: JSON.stringify({
          dayOfWeek: ctx.dayOfWeek,
          startTime: ctx.startTime,
          endTime: ctx.endTime,
          department: ctx.department,
          batchId: ctx.baseBatchId,
          courseCode: ctx.courseCode,
          courseName: ctx.courseName,
          labRequirement: ctx.labRequirement,
          classSize: ctx.classSize,
          labAName: labAOverride || undefined,
          labBName: labBOverride || undefined,
          primaryFacultyId: ctx.primaryFacultyId || undefined,
          excludeSlotId: ctx.slotId || undefined,
        }),
      });
      setSplitPlan(plan);
      setSplitLabAName(plan.batch1.courseName);
      setSplitLabBName(plan.batch2.courseName);
      setSplitCode1(plan.batch1.suggestedCourseCode);
      setSplitCode2(plan.batch2.suggestedCourseCode);
      setSplitSize1(plan.batch1.classSize);
      setSplitSize2(plan.batch2.classSize);
      setSplitRoom1(plan.batch1.room?.room_name || plan.availableRooms[0]?.room_name || '');
      setSplitRoom2(
        plan.batch2.room?.room_name ||
          plan.availableRooms.find((r) => r.room_name !== plan.batch1.room?.room_name)?.room_name ||
          '',
      );
      setSplitFac1(plan.batch1.faculty?.faculty_id || plan.availableFaculty[0]?.faculty_id || '');
      setSplitFac2(
        plan.batch2.faculty?.faculty_id ||
          plan.availableFaculty.find((f) => f.faculty_id !== plan.batch1.faculty?.faculty_id)?.faculty_id ||
          '',
      );
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Unable to plan lab batch split.');
    } finally {
      setSplitLoading(false);
    }
  }

  async function openSplitFromSlot(slot: TimetableSlot) {
    const ctx = {
      slotId: slot.slot_id,
      department: slot.department,
      year: slot.year,
      semester: slot.semester,
      baseBatchId: slot.batch_id.replace(/-B[12]$/i, ''),
      dayOfWeek: slot.day_of_week,
      startTime: slot.start_time,
      endTime: slot.end_time,
      courseCode: slot.course_code,
      courseName: slot.course_name,
      labRequirement: slot.lab_requirement || slot.course_name,
      classSize: slot.class_size,
      primaryFacultyId: slot.faculty_id,
    };
    setSplitCtx(ctx);
    setSplitPlan(null);
    setSplitModalOpen(true);
    await requestSplitPlan(ctx);
  }

  async function openSplitFromAddForm() {
    const ctx = {
      slotId: null,
      department,
      year: Number(year) || 3,
      semester: Number(semester) || 5,
      baseBatchId: (batchId || 'Sec-A').trim().replace(/-B[12]$/i, ''),
      dayOfWeek,
      startTime,
      endTime,
      courseCode: (courseCode || 'CS312').trim().toUpperCase(),
      courseName: (courseName || 'CN and OS Lab').trim(),
      labRequirement: labRequirement || courseName || 'CN and OS Lab',
      classSize: Math.max(2, Number(classSize) || 60),
      primaryFacultyId: facultyId || null,
    };
    setShowAdd(false);
    setSplitCtx(ctx);
    setSplitPlan(null);
    setSplitModalOpen(true);
    await requestSplitPlan(ctx);
  }

  async function handleConfirmSplit(e: React.FormEvent) {
    e.preventDefault();
    if (!splitCtx) return;
    setSplitSubmitting(true);
    setSplitError(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        batch1Id: string;
        batch2Id: string;
        summary: string;
      }>('/api/timetable/split-lab', {
        method: 'POST',
        body: JSON.stringify({
          slotId: splitCtx.slotId,
          department: splitCtx.department,
          year: splitCtx.year,
          semester: splitCtx.semester,
          baseBatchId: splitCtx.baseBatchId,
          dayOfWeek: splitCtx.dayOfWeek,
          startTime: splitCtx.startTime,
          endTime: splitCtx.endTime,
          batch1: {
            courseCode: splitCode1,
            courseName: splitLabAName,
            room: splitRoom1,
            facultyId: splitFac1,
            classSize: Number(splitSize1),
            labRequirement: splitLabAName,
          },
          batch2: {
            courseCode: splitCode2,
            courseName: splitLabBName,
            room: splitRoom2,
            facultyId: splitFac2,
            classSize: Number(splitSize2),
            labRequirement: splitLabBName,
          },
        }),
      });
      setSplitModalOpen(false);
      setSplitPlan(null);
      setNotice({
        kind: 'ok',
        text: `Lab split scheduled in parallel — ${res.summary}`,
      });
      await loadSlots();
      onChanged?.();
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Unable to save lab batch split.');
    } finally {
      setSplitSubmitting(false);
    }
  }

  const filteredSlots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return slots.filter((s) => {
      if (slotTypeFilter !== 'all' && s.slot_type !== slotTypeFilter) return false;
      if (!q) return true;
      return (
        s.course_code.toLowerCase().includes(q) ||
        s.course_name.toLowerCase().includes(q) ||
        s.room.toLowerCase().includes(q) ||
        s.faculty_name.toLowerCase().includes(q) ||
        s.batch_id.toLowerCase().includes(q) ||
        s.department.toLowerCase().includes(q)
      );
    });
  }, [slots, slotTypeFilter, searchQuery]);

  const scheduleStats = useMemo(() => {
    let labs = 0;
    let splitBatches = 0;
    let subs = 0;
    let attention = 0;
    for (const s of slots) {
      if (s.slot_type === 'Lab') labs += 1;
      if (/-B[12]$/i.test(s.batch_id)) splitBatches += 1;
      if (s.status === 'substituted') subs += 1;
      const overCap = typeof s.room_capacity === 'number' && s.class_size > s.room_capacity;
      if (s.status === 'interrupted' || s.has_conflict || overCap) attention += 1;
    }
    return { total: slots.length, labs, splitBatches, subs, attention };
  }, [slots]);

  const dayCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const day of DAYS) counts[day] = 0;
    for (const s of filteredSlots) {
      counts[s.day_of_week] = (counts[s.day_of_week] || 0) + 1;
    }
    return counts;
  }, [filteredSlots]);

  const timeWindows = useMemo(() => {
    const map = new Map<string, { start: string; end: string; key: string }>();
    for (const s of filteredSlots) {
      const key = `${s.start_time}–${s.end_time}`;
      if (!map.has(key)) {
        map.set(key, { start: s.start_time, end: s.end_time, key });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end),
    );
  }, [filteredSlots]);

  const weeklyGrid = useMemo(() => {
    const grid: Record<string, Record<string, TimetableSlot[]>> = {};
    for (const s of filteredSlots) {
      const windowKey = `${s.start_time}–${s.end_time}`;
      if (!grid[windowKey]) grid[windowKey] = {};
      if (!grid[windowKey][s.day_of_week]) grid[windowKey][s.day_of_week] = [];
      grid[windowKey][s.day_of_week].push(s);
    }
    return grid;
  }, [filteredSlots]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Timetable</h1>
          <p className="mt-1 text-sm text-[#475569]">
            {user.userRole === 'student' &&
              `Locked to your department (${user.department}), Year ${user.year}, Section ${user.section || user.batchId}${user.registrationNumber ? ` · Reg ${user.registrationNumber}` : ''}.`}
            {user.userRole === 'faculty' &&
              'Your assigned lectures, labs, sizes, and substitution classes. Report interruptions to find alternate rooms.'}
            {user.userRole === 'admin' &&
              'Master schedule with class/lab size checks, conflict detection, and compatible alternate room recommendations.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-0.5 bg-[#F1F5F9] border border-[#CBD5E1] rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('weekly')}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded transition-colors ${
                viewMode === 'weekly'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Weekly Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded transition-colors ${
                viewMode === 'list'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List View
            </button>
          </div>
          {user.userRole === 'admin' && (
            <>
              <select
                aria-label="Filter timetable by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-9 px-3 text-sm bg-white border border-[#CBD5E1] rounded-md"
              >
                <option value="all">All departments</option>
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowGenerate(true)}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-sm font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md whitespace-nowrap"
              >
                <Wand2 className="w-4 h-4" />
                Generate timetable
              </button>
              <button
                type="button"
                onClick={() => {
                  setLiveCheck(null);
                  setShowAdd(true);
                }}
                className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-semibold btn-3d rounded-md whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Add slot
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-center justify-between gap-4 px-4 py-3 text-sm rounded-md border ${
            notice.kind === 'ok'
              ? 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3 Independent Session Timers (Class Period / Lab / Break) */}
      <ScheduleTimers />

      {/* Live Timetable Summary Strip */}
      <div className="surface-3d rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--border-color)] overflow-hidden">
        <div className="px-5 py-3.5">
          <div className="text-xs theme-text-muted">Scheduled Sessions</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {scheduleStats.total}
          </div>
          <div className="text-[11px] theme-text-muted">Monday–Saturday active</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs theme-text-muted">Lab &amp; Practical Slots</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">
            {scheduleStats.labs}
          </div>
          <div className="text-[11px] theme-text-muted">
            {scheduleStats.splitBatches} parallel split batch(es)
          </div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs theme-text-muted">Active Substitutions</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#B45309]">
            {scheduleStats.subs}
          </div>
          <div className="text-[11px] theme-text-muted">AI-covered instructor slots</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-xs theme-text-muted">Attention Needed</div>
          <div
            className={`mt-1 text-2xl font-bold tabular-nums ${
              scheduleStats.attention > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
            }`}
          >
            {scheduleStats.attention}
          </div>
          <div className="text-[11px] theme-text-muted">
            {scheduleStats.attention > 0 ? 'Conflicts or interruptions' : 'No room conflicts'}
          </div>
        </div>
      </div>

      {/* Filter & Legend Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search course, room, faculty..."
              className="h-9 w-64 pl-8 pr-3 text-xs bg-white border border-[#CBD5E1] rounded-md"
            />
          </div>
          <div
            role="tablist"
            aria-label="Filter by session type"
            className="inline-flex items-center p-0.5 theme-subtle border theme-border rounded-md"
          >
            {(['all', 'Lecture', 'Lab', 'Seminar'] as const).map((t) => {
              const active = slotTypeFilter === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSlotTypeFilter(t)}
                  className={`h-8 px-2.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                    active
                      ? 'theme-surface text-[var(--text-primary)] shadow-xs'
                      : 'theme-text-secondary hover:text-[var(--text-primary)]'
                  }`}
                >
                  {t === 'all' ? 'All types' : t}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] theme-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#F8FAFC] border border-[#CBD5E1]" />
            Lecture / Seminar
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#EFF6FF] border border-[#93C5FD]" />
            Lab / Split Batch
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#FFFBEB] border border-[#FCD34D]" />
            Substituted
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#FFF7ED] border border-[#FDBA74]" />
            Needs Attention
          </span>
        </div>
      </div>

      <div className="surface-3d rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-12 bg-[#F1F5F9] rounded animate-pulse" />
            ))}
          </div>
        ) : viewMode === 'weekly' ? (
          filteredSlots.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <div className="text-sm font-medium text-[#0F172A]">
                No classes match the active filters.
              </div>
              <div className="text-xs text-[#64748B]">
                Try clearing the search term or switching back to all session types.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs border-collapse">
                <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-[11px] font-semibold text-[#475569]">
                  <tr>
                    <th className="py-3 px-3 w-32 border-r border-[#E2E6EC] sticky left-0 bg-[#F8FAFC] z-10">
                      Time Window
                    </th>
                    {DAYS.map((day) => (
                      <th
                        key={day}
                        className="py-3 px-3 border-r last:border-r-0 border-[#E2E6EC] min-w-[162px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#0F172A]">{day}</span>
                          <span className="font-mono text-[10px] font-normal text-[#64748B] tabular-nums">
                            {dayCounts[day]}
                          </span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EC]">
                  {timeWindows.map((tw, idx) => {
                    const prevWindow = idx > 0 ? timeWindows[idx - 1] : null;
                    const showLunchDivider =
                      prevWindow !== null && prevWindow.start < '13:00' && tw.start >= '13:30';
                    return (
                      <React.Fragment key={tw.key}>
                        {showLunchDivider && (
                          <tr className="bg-[#F1F5F9]/75">
                            <td
                              colSpan={DAYS.length + 1}
                              className="py-1.5 px-3 text-[11px] font-medium text-[#64748B] text-center tracking-wide tabular-nums"
                            >
                              Midday Lunch Break · 12:30–14:00 (Labs extending to 13:30 overlap break)
                            </td>
                          </tr>
                        )}
                        <tr className="align-top">
                          <td className="py-3 px-3 font-mono font-semibold text-[#0F172A] tabular-nums whitespace-nowrap border-r border-[#E2E6EC] bg-[#F8FAFC] sticky left-0 z-10">
                            <div>{tw.start}</div>
                            <div className="text-[10px] font-normal text-[#64748B]">to {tw.end}</div>
                          </td>
                          {DAYS.map((day) => {
                            const cellSlots = weeklyGrid[tw.key]?.[day] || [];
                            return (
                              <td
                                key={day}
                                className="p-2 border-r last:border-r-0 border-[#E2E6EC] bg-white align-top"
                              >
                                {cellSlots.length === 0 ? (
                                  <div className="h-full min-h-[64px] flex items-center justify-center text-[#CBD5E1]">
                                    —
                                  </div>
                                ) : (
                                  <div className="space-y-2">
                                    {cellSlots.map((slot) => {
                                      const overCapacity =
                                        typeof slot.room_capacity === 'number' &&
                                        slot.class_size > slot.room_capacity;
                                      const needsAttention =
                                        slot.status === 'interrupted' ||
                                        slot.has_conflict ||
                                        overCapacity;
                                      const isSub = slot.status === 'substituted';
                                      const isSplitBatch = /-B[12]$/i.test(slot.batch_id);
                                      const canReport =
                                        user.userRole === 'admin' ||
                                        (user.userRole === 'faculty' &&
                                          slot.faculty_id === user.userId);
                                      const cardTone = needsAttention
                                        ? 'bg-[#FFF7ED] border-[#FDBA74]'
                                        : isSub
                                          ? 'bg-[#FFFBEB] border-[#FCD34D]'
                                          : slot.slot_type === 'Lab'
                                            ? 'bg-[#EFF6FF] border-[#BFDBFE]'
                                            : 'bg-[#F8FAFC] border-[#E2E6EC]';

                                      return (
                                        <div
                                          key={slot.slot_id}
                                          className={`rounded-lg border p-2.5 space-y-1.5 transition-transform duration-150 hover:-translate-y-0.5 ${cardTone}`}
                                        >
                                          <div className="flex items-start justify-between gap-1.5">
                                            <span className="font-mono font-bold text-[#0F172A]">
                                              {slot.course_code}
                                            </span>
                                            <span className="text-[10px] font-medium text-[#475569]">
                                              {slot.slot_type}
                                            </span>
                                          </div>
                                          <div className="font-medium text-[#0F172A] leading-snug">
                                            {slot.course_name}
                                          </div>
                                          <div className="text-[11px] text-[#475569] font-mono tabular-nums">
                                            {slot.room} · {slot.class_size}/{slot.room_capacity ?? '—'}
                                          </div>
                                          <div className="text-[11px] text-[#334155]">
                                            <span className="font-medium">{slot.faculty_name}</span>
                                            {slot.original_faculty_name && (
                                              <div className="text-[#B45309] font-medium">
                                                Covering for {slot.original_faculty_name}
                                              </div>
                                            )}
                                          </div>
                                          <div className="text-[10px] font-mono text-[#64748B]">
                                            {slot.batch_id}
                                            {isSplitBatch ? ' · Split batch' : ''}
                                          </div>
                                          {needsAttention && (
                                            <div className="text-[10px] font-semibold text-[#B91C1C]">
                                              {slot.status === 'interrupted'
                                                ? 'Interrupted'
                                                : 'Conflict / Size issue'}
                                            </div>
                                          )}
                                      {needsAttention &&
                                        slot.suggested_alternates &&
                                        slot.suggested_alternates.length > 0 &&
                                        canReport && (
                                          <div className="flex flex-wrap gap-1 pt-0.5">
                                            {slot.suggested_alternates.slice(0, 2).map((alt) => (
                                              <button
                                                key={alt.room_id}
                                                type="button"
                                                onClick={() =>
                                                  handleReassignRoom(slot, alt.room_name)
                                                }
                                                className="px-1.5 py-0.5 text-[10px] font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded"
                                              >
                                                → {alt.room_name} ({alt.capacity})
                                              </button>
                                            ))}
                                          </div>
                                        )}
                                      {user.userRole !== 'student' && (
                                        <div className="flex flex-wrap gap-1 pt-1 border-t border-[#E2E6EC]/70">
                                          {canReport && slot.slot_type === 'Lab' && slot.class_size >= 10 && (
                                            <button
                                              type="button"
                                              onClick={() => openSplitFromSlot(slot)}
                                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                                                slot.split_recommended
                                                  ? 'text-white bg-[#B45309] border-[#B45309] hover:bg-[#92400E]'
                                                  : 'text-[#4338CA] bg-white border-[#C7D2FE] hover:bg-[#EEF2FF]'
                                              }`}
                                            >
                                              <Split className="w-2.5 h-2.5" />
                                              Split Lab
                                            </button>
                                          )}
                                          {user.userRole === 'admin' && (
                                            <button
                                              type="button"
                                              onClick={() => openAiSubstituteModal(slot)}
                                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded"
                                            >
                                              <Sparkles className="w-2.5 h-2.5" />
                                              AI Substitute
                                            </button>
                                          )}
                                          {canReport && slot.status !== 'interrupted' && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setInterruptTarget(slot);
                                                setInterruptReason('');
                                              }}
                                              className="px-1.5 py-0.5 text-[10px] font-medium text-[#B45309] bg-white border border-[#FDE68A] hover:bg-[#FFFBEB] rounded"
                                            >
                                              Interrupt
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Day / Time</th>
                  <th className="py-3 px-4">Course &amp; Lab Fit</th>
                  <th className="py-3 px-4">Class Size / Room Cap</th>
                  <th className="py-3 px-4">Room / Instructor</th>
                  <th className="py-3 px-4">Status &amp; Alternates</th>
                  {user.userRole !== 'student' && (
                    <th className="py-3 px-4 text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {filteredSlots.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                      No classes match the active filters.
                    </td>
                  </tr>
                ) : (
                  filteredSlots.map((slot) => {
                    const overCapacity =
                      typeof slot.room_capacity === 'number' && slot.class_size > slot.room_capacity;
                    const needsAttention = slot.status === 'interrupted' || slot.has_conflict || overCapacity;
                    const canReport =
                      user.userRole === 'admin' ||
                      (user.userRole === 'faculty' && slot.faculty_id === user.userId);

                    return (
                      <React.Fragment key={slot.slot_id}>
                        <tr className={needsAttention ? 'bg-[#FFF7ED]' : 'hover:bg-[#F8FAFC]'}>
                          <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-[#0F172A]">{slot.day_of_week}</div>
                            <div className="font-mono text-[#475569]">
                              {slot.start_time}–{slot.end_time}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#0F172A]">{slot.course_name}</div>
                            <div className="text-xs text-[#64748B]">
                              <span className="font-mono">{slot.course_code}</span> · {slot.slot_type} · {slot.batch_id}
                            </div>
                            {slot.lab_requirement && (
                              <div className="text-xs text-[#475569] mt-0.5">
                                Requires: {slot.lab_requirement}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs tabular-nums">
                            <div
                              className={`font-semibold ${
                                overCapacity ? 'text-[#B91C1C]' : 'text-[#0F172A]'
                              }`}
                            >
                              {slot.class_size} / {slot.room_capacity ?? '—'} seats
                            </div>
                            <div className="text-[#64748B]">
                              {slot.room_type || slot.slot_type}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div className="font-mono font-medium text-[#0F172A]">{slot.room}</div>
                            <div className="text-[#475569]">{slot.faculty_name}</div>
                            {slot.original_faculty_name && (
                              <div className="text-[#B45309] font-medium mt-0.5">
                                Covering for {slot.original_faculty_name}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-xs">
                            <div
                              className={`font-semibold capitalize ${
                                slot.status === 'interrupted' || slot.has_conflict
                                  ? 'text-[#B91C1C]'
                                  : slot.status === 'substituted'
                                    ? 'text-[#B45309]'
                                    : 'text-[#15803D]'
                              }`}
                            >
                              {slot.status === 'interrupted'
                                ? 'Interrupted'
                                : slot.has_conflict
                                  ? 'Conflict detected'
                                  : slot.status}
                            </div>
                            {slot.interruption_reason && (
                              <div className="text-[#9A3412] mt-0.5">{slot.interruption_reason}</div>
                            )}
                            {slot.conflict_reasons && slot.conflict_reasons.length > 0 && (
                              <div className="text-[#991B1B] mt-0.5">
                                {slot.conflict_reasons[0]}
                              </div>
                            )}
                          </td>
                          {user.userRole !== 'student' && (
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canReport && slot.slot_type === 'Lab' && slot.class_size >= 10 && (
                                  <button
                                    type="button"
                                    onClick={() => openSplitFromSlot(slot)}
                                    className={`h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium rounded-md border ${
                                      slot.split_recommended
                                        ? 'text-white bg-[#B45309] border-[#B45309] hover:bg-[#92400E]'
                                        : 'text-[#4338CA] border-[#C7D2FE] hover:bg-[#EEF2FF]'
                                    }`}
                                  >
                                    <Split className="w-3.5 h-3.5" />
                                    Split Lab
                                  </button>
                                )}
                                {user.userRole === 'admin' && (
                                  <button
                                    type="button"
                                    onClick={() => openAiSubstituteModal(slot)}
                                    className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    AI Substitute
                                  </button>
                                )}
                                {canReport && slot.status !== 'interrupted' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInterruptTarget(slot);
                                      setInterruptReason('');
                                    }}
                                    className="h-8 px-2.5 text-xs font-medium text-[#B45309] border border-[#FDE68A] hover:bg-[#FFFBEB] rounded-md"
                                  >
                                    Report interruption
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                        {needsAttention &&
                          slot.suggested_alternates &&
                          slot.suggested_alternates.length > 0 && (
                            <tr className="bg-[#FFFBEB]">
                              <td colSpan={6} className="px-4 py-3 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0" />
                                  <span className="font-semibold text-[#92400E]">
                                    Compatible alternate rooms ({slot.class_size}+ seats):
                                  </span>
                                  {slot.suggested_alternates.map((alt) => (
                                    <button
                                      key={alt.room_id}
                                      type="button"
                                      disabled={!canReport}
                                      onClick={() => handleReassignRoom(slot, alt.room_name)}
                                      className="h-7 px-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] disabled:opacity-60 rounded-md"
                                    >
                                      Move to {alt.room_name} ({alt.capacity} seats)
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Timetable Slot Modal with Live Conflict Check */}
      {showAdd && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-xl surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A]">Schedule class or lab slot</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-[#64748B] hover:text-[#0F172A]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddSlot} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Course code</label>
                  <input required value={courseCode} onChange={(e) => setCourseCode(e.target.value)} placeholder="CS320" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Type</label>
                  <select value={slotType} onChange={(e) => setSlotType(e.target.value as 'Lecture' | 'Lab' | 'Seminar')} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    <option value="Lecture">Lecture</option>
                    <option value="Lab">Lab</option>
                    <option value="Seminar">Seminar</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Course name</label>
                <input required value={courseName} onChange={(e) => setCourseName(e.target.value)} placeholder="Computer Networks" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Department</label>
                  <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Section</label>
                  <input required value={batchId} onChange={(e) => setBatchId(e.target.value)} placeholder="Sec-A" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Class / lab size</label>
                  <input type="number" min={1} max={500} required value={classSize} onChange={(e) => setClassSize(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md tabular-nums" />
                </div>
              </div>
              {slotType === 'Lab' && (
                <div>
                  <label className="block text-xs font-medium mb-1">Lab requirement / specialization</label>
                  <input value={labRequirement} onChange={(e) => setLabRequirement(e.target.value)} placeholder="e.g., Systems Lab, Embedded Systems, CAD Simulation" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
              )}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Day</label>
                  <select value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    {DAYS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Start</label>
                  <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">End</label>
                  <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Room / Lab</label>
                  <select value={room} onChange={(e) => setRoom(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    {rooms.map((rm) => (
                      <option key={rm.room_id} value={rm.room_name}>
                        {rm.room_name} ({rm.room_type} · {rm.capacity} seats)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Assigned faculty</label>
                  <select value={facultyId} onChange={(e) => setFacultyId(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    {facultyOptions.map((f) => (
                      <option key={f.faculty_id} value={f.faculty_id}>
                        {f.faculty_name} ({f.department})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Year</label>
                  <input type="number" min={1} max={4} required value={year} onChange={(e) => setYear(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Semester</label>
                  <input type="number" min={1} max={8} required value={semester} onChange={(e) => setSemester(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
              </div>

              {liveCheck && (
                <div
                  className={`p-3.5 text-xs rounded-md border space-y-2 ${
                    liveCheck.hasConflict
                      ? 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]'
                      : 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
                  }`}
                >
                  {!liveCheck.hasConflict ? (
                    <div className="font-semibold">No conflicts found. Room size and suitability verified.</div>
                  ) : (
                    <>
                      <div className="font-semibold">Conflict detected:</div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {liveCheck.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      {liveCheck.alternates.length > 0 && (
                        <div className="pt-2 border-t border-[#FECACA]">
                          <div className="font-semibold text-[#0F172A] mb-1.5">
                            Compatible alternate rooms (click to select):
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {liveCheck.alternates.slice(0, 5).map((alt) => (
                              <button
                                key={alt.room_id}
                                type="button"
                                onClick={() => {
                                  setRoom(alt.room_name);
                                  setLiveCheck(null);
                                }}
                                className="h-7 px-2.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md"
                              >
                                {alt.room_name} · {alt.capacity} seats
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {slotType === 'Lab' && Number(classSize) >= 2 && (
                        <div className="pt-2 border-t border-[#FECACA] flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[#7F1D1D]">
                            No single lab fits {classSize} students? Split into 2 parallel lab batches (e.g., CN Lab &amp; OS Lab).
                          </span>
                          <button
                            type="button"
                            onClick={openSplitFromAddForm}
                            className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-semibold text-white bg-[#4338CA] hover:bg-[#3730A3] rounded-md"
                          >
                            <Split className="w-3.5 h-3.5" />
                            Split into 2 Lab Batches
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E2E6EC]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={runConflictCheck}
                    className="h-9 px-3.5 text-xs font-medium text-[#1D4ED8] border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md"
                  >
                    Check conflicts &amp; size
                  </button>
                  {slotType === 'Lab' && Number(classSize) >= 2 && (
                    <button
                      type="button"
                      onClick={openSplitFromAddForm}
                      className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#4338CA] border border-[#C7D2FE] hover:bg-[#EEF2FF] rounded-md"
                    >
                      <Split className="w-3.5 h-3.5" />
                      Split into 2 batches
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowAdd(false)} className="h-9 px-4 text-sm text-[#475569]">Cancel</button>
                  <button type="submit" className="h-9 px-4 text-sm font-semibold text-white bg-[#1D4ED8] rounded-md">Save slot</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Generate Timetable Modal */}
      {showGenerate && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A]">Generate conflict-free timetable</h3>
              <button type="button" onClick={() => setShowGenerate(false)} className="text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleGenerateTimetable} className="p-6 space-y-4">
              <p className="text-xs text-[#475569] leading-relaxed">
                Automatically schedules lectures and a lab session by matching available rooms with
                sufficient capacity and lab specialization, avoiding room and faculty conflicts.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Department</label>
                  <select value={genDept} onChange={(e) => setGenDept(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    {DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Section</label>
                  <input required value={genBatch} onChange={(e) => setGenBatch(e.target.value)} placeholder="Sec-B" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Year</label>
                  <input type="number" min={1} max={4} required value={genYear} onChange={(e) => setGenYear(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Semester</label>
                  <input type="number" min={1} max={8} required value={genSemester} onChange={(e) => setGenSemester(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Lecture class size</label>
                  <input type="number" min={10} max={200} required value={genClassSize} onChange={(e) => setGenClassSize(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Lab group size</label>
                  <input type="number" min={10} max={100} required value={genLabSize} onChange={(e) => setGenLabSize(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md tabular-nums" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
                <button type="button" onClick={() => setShowGenerate(false)} className="h-9 px-4 text-sm text-[#475569]">Cancel</button>
                <button type="submit" disabled={generating} className="h-9 px-4 text-sm font-semibold text-white bg-[#1D4ED8] disabled:opacity-60 rounded-md">
                  {generating ? 'Generating...' : 'Generate schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Interruption Modal */}
      {interruptTarget && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A]">
                Report interruption · {interruptTarget.course_code}
              </h3>
              <button type="button" onClick={() => setInterruptTarget(null)} className="text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReportInterruption} className="p-6 space-y-4">
              <p className="text-xs text-[#475569]">
                Reporting an interruption on <strong>{interruptTarget.room}</strong> (
                {interruptTarget.class_size} students, {interruptTarget.slot_type}) will immediately
                surface compatible alternate rooms with sufficient capacity.
              </p>
              <div>
                <label className="block text-xs font-medium mb-1">Reason for interruption</label>
                <input
                  required
                  minLength={3}
                  value={interruptReason}
                  onChange={(e) => setInterruptReason(e.target.value)}
                  placeholder="e.g., Power outage in lab, projector failure, maintenance"
                  className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
                <button type="button" onClick={() => setInterruptTarget(null)} className="h-9 px-4 text-sm text-[#475569]">Cancel</button>
                <button type="submit" className="h-9 px-4 text-sm font-semibold text-white bg-[#B45309] hover:bg-[#92400E] rounded-md">
                  Find alternate room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AI Substitute Recommendations Modal */}
      {subModalSlot && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="text-base font-semibold text-[#0F172A]">
                  AI Substitute Recommendations · {subModalSlot.course_code}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSubModalSlot(null)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg p-3">
                <div className="font-semibold text-[#0F172A]">
                  {subModalSlot.course_name} ({subModalSlot.batch_id})
                </div>
                <div className="mt-0.5 tabular-nums">
                  {subModalSlot.day_of_week} · {subModalSlot.start_time}–{subModalSlot.end_time} ·{' '}
                  {subModalSlot.room} · Current: {subModalSlot.faculty_name}
                  {subModalSlot.original_faculty_name
                    ? ` (covering for ${subModalSlot.original_faculty_name})`
                    : ''}
                </div>
                <div className="mt-1 text-[#64748B]">
                  Ranked by subject compatibility (50 pts), workload balance (30 pts), and slot
                  availability (20 pts). Selecting a teacher modifies the timetable immediately.
                </div>
              </div>

              {subLoading ? (
                <div className="py-8 text-center text-sm text-[#64748B]">
                  Scoring faculty by subject compatibility and workload...
                </div>
              ) : subCandidates.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#64748B]">
                  No eligible substitute teachers found.
                </div>
              ) : (
                <div className="space-y-3">
                  {subCandidates.map((cand, idx) => (
                    <div
                      key={cand.faculty_id}
                      className={`border rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        idx === 0 && cand.isAvailable
                          ? 'bg-[#EFF6FF] border-[#93C5FD]'
                          : 'bg-white border-[#E2E6EC]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#0F172A]">
                            {cand.faculty_name}
                          </span>
                          <span className="text-xs font-mono font-bold text-[#1D4ED8] tabular-nums">
                            {cand.compatibilityScore}% match
                          </span>
                          {idx === 0 && cand.isAvailable && (
                            <span className="text-[11px] font-semibold text-[#15803D]">
                              Best fit
                            </span>
                          )}
                          {!cand.isAvailable && (
                            <span className="text-[11px] font-semibold text-[#B91C1C]">
                              Slot conflict
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#475569]">
                          {cand.department} · Expertise: {cand.expertise}
                        </div>
                        <div className="text-xs text-[#334155] tabular-nums">
                          Subject {cand.subjectScore}/50 · Workload {cand.workloadScore}/30 (
                          {cand.totalWorkload} active class{cand.totalWorkload === 1 ? '' : 'es'}) ·{' '}
                          {cand.isAvailable ? 'Free' : 'Busy'}
                        </div>
                        <div className="text-xs text-[#64748B]">{cand.aiReason}</div>
                      </div>
                      <button
                        type="button"
                        disabled={subApplyingId === cand.faculty_id}
                        onClick={() => applySubstitute(subModalSlot, cand)}
                        className="h-9 px-3.5 shrink-0 inline-flex items-center justify-center gap-1.5 text-xs font-semibold btn-3d disabled:opacity-60 rounded-md whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        {subApplyingId === cand.faculty_id
                          ? 'Updating...'
                          : 'Assign & Update Timetable'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Split Lab into 2 Parallel Batches Modal */}
      {splitModalOpen && splitCtx && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Split className="w-4 h-4 text-[#4338CA]" />
                <h3 className="text-base font-semibold text-[#0F172A]">
                  Split Lab into 2 Parallel Batches · {splitCtx.baseBatchId}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSplitModalOpen(false)}
                className="text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSplit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="text-xs text-[#334155] bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg p-3 space-y-1">
                <div className="font-semibold text-[#0F172A]">
                  {splitCtx.courseName} · {splitCtx.classSize} students · {splitCtx.dayOfWeek}{' '}
                  {splitCtx.startTime}–{splitCtx.endTime}
                </div>
                <div>
                  {splitLoading
                    ? 'Checking available labs and matching two distinct faculty members...'
                    : splitPlan?.reason ||
                      'Divide the class into two sub-batches running simultaneously in two separate labs with two available faculty members.'}
                </div>
              </div>

              {splitError && (
                <div className="p-3 text-xs bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded-md">
                  {splitError}
                </div>
              )}

              <div className="flex flex-wrap items-end gap-3 pb-3 border-b border-[#E2E6EC]">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Batch 1 Lab Subject (e.g., CN Lab)
                  </label>
                  <input
                    required
                    value={splitLabAName}
                    onChange={(e) => setSplitLabAName(e.target.value)}
                    placeholder="CN Lab"
                    className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md"
                  />
                </div>
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Batch 2 Lab Subject (e.g., OS Lab)
                  </label>
                  <input
                    required
                    value={splitLabBName}
                    onChange={(e) => setSplitLabBName(e.target.value)}
                    placeholder="OS Lab"
                    className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md"
                  />
                </div>
                <button
                  type="button"
                  disabled={splitLoading}
                  onClick={() => requestSplitPlan(splitCtx, splitLabAName, splitLabBName)}
                  className="h-9 px-3 text-xs font-medium text-[#4338CA] bg-[#EEF2FF] border border-[#C7D2FE] hover:bg-[#E0E7FF] rounded-md whitespace-nowrap"
                >
                  Re-plan with AI
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Batch 1 Card */}
                <div className="border border-[#BFDBFE] bg-[#EFF6FF]/60 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Batch 1 ({splitCtx.baseBatchId}-B1)
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#1D4ED8] tabular-nums">
                      {splitSize1} students
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium mb-1">Course code</label>
                      <input
                        required
                        value={splitCode1}
                        onChange={(e) => setSplitCode1(e.target.value)}
                        className="w-full h-8 px-2 text-xs font-mono bg-white border border-[#CBD5E1] rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium mb-1">Students</label>
                      <input
                        type="number"
                        min={1}
                        max={300}
                        required
                        value={splitSize1}
                        onChange={(e) => setSplitSize1(Number(e.target.value) || 1)}
                        className="w-full h-8 px-2 text-xs tabular-nums bg-white border border-[#CBD5E1] rounded-md"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Lab room (free)</label>
                    <select
                      required
                      value={splitRoom1}
                      onChange={(e) => setSplitRoom1(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                    >
                      <option value="">Select lab...</option>
                      {(splitPlan?.availableRooms || rooms.filter((r) => r.room_type === 'Lab')).map((rm) => (
                        <option key={rm.room_id} value={rm.room_name}>
                          {rm.room_name} ({rm.capacity} seats · {rm.suitable_for})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Faculty 1 (free)</label>
                    <select
                      required
                      value={splitFac1}
                      onChange={(e) => setSplitFac1(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                    >
                      <option value="">Select faculty...</option>
                      {(splitPlan?.availableFaculty || []).map((f) => (
                        <option key={f.faculty_id} value={f.faculty_id}>
                          {f.faculty_name} · {f.compatibilityScore}% · load {f.totalWorkload}
                          {!f.isAvailable ? ' (busy)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Batch 2 Card */}
                <div className="border border-[#C7D2FE] bg-[#EEF2FF]/60 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#0F172A]">
                      Batch 2 ({splitCtx.baseBatchId}-B2)
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#4338CA] tabular-nums">
                      {splitSize2} students
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium mb-1">Course code</label>
                      <input
                        required
                        value={splitCode2}
                        onChange={(e) => setSplitCode2(e.target.value)}
                        className="w-full h-8 px-2 text-xs font-mono bg-white border border-[#CBD5E1] rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium mb-1">Students</label>
                      <input
                        type="number"
                        min={1}
                        max={300}
                        required
                        value={splitSize2}
                        onChange={(e) => setSplitSize2(Number(e.target.value) || 1)}
                        className="w-full h-8 px-2 text-xs tabular-nums bg-white border border-[#CBD5E1] rounded-md"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Lab room (free &amp; distinct)</label>
                    <select
                      required
                      value={splitRoom2}
                      onChange={(e) => setSplitRoom2(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                    >
                      <option value="">Select lab...</option>
                      {(splitPlan?.availableRooms || rooms.filter((r) => r.room_type === 'Lab')).map((rm) => (
                        <option key={rm.room_id} value={rm.room_name}>
                          {rm.room_name} ({rm.capacity} seats · {rm.suitable_for})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium mb-1">Faculty 2 (free &amp; distinct)</label>
                    <select
                      required
                      value={splitFac2}
                      onChange={(e) => setSplitFac2(e.target.value)}
                      className="w-full h-9 px-2.5 text-xs bg-white border border-[#CBD5E1] rounded-md"
                    >
                      <option value="">Select faculty...</option>
                      {(splitPlan?.availableFaculty || []).map((f) => (
                        <option key={f.faculty_id} value={f.faculty_id}>
                          {f.faculty_name} · {f.compatibilityScore}% · load {f.totalWorkload}
                          {!f.isAvailable ? ' (busy)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
                <button
                  type="button"
                  onClick={() => setSplitModalOpen(false)}
                  className="h-9 px-4 text-sm text-[#475569]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={splitSubmitting || splitLoading || !splitRoom1 || !splitRoom2 || !splitFac1 || !splitFac2}
                  className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-semibold btn-3d disabled:opacity-60 rounded-md"
                >
                  <Split className="w-4 h-4" />
                  {splitSubmitting ? 'Scheduling...' : 'Confirm & Schedule 2 Lab Batches'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Classrooms & Labs capacity and suitability directory
export function RoomsView({ user, onChanged }: { user: AuthUser; onChanged?: () => void }) {
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [impacted, setImpacted] = useState<
    Array<{
      slot_id: string;
      course_code: string;
      course_name: string;
      day_of_week: string;
      start_time: string;
      end_time: string;
      class_size: number;
      alternates: AlternateRoomSuggestion[];
    }>
  >([]);

  const [roomName, setRoomName] = useState('');
  const [roomType, setRoomType] = useState<'Lecture Hall' | 'Lab' | 'Seminar Room'>('Lab');
  const [capacity, setCapacity] = useState('45');
  const [suitableFor, setSuitableFor] = useState('');
  const [department, setDepartment] = useState('Computer Science');

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ rooms: RoomRecord[] }>('/api/rooms');
      setRooms(res.rooms);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  async function handleAddRoom(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiRequest('/api/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomName,
          roomType,
          capacity: Number(capacity),
          suitableFor,
          department,
        }),
      });
      setShowAdd(false);
      setRoomName('');
      setSuitableFor('');
      setFeedback(`Added ${roomName} (${capacity} seats).`);
      await loadRooms();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to add room.');
    }
  }

  async function toggleRoomStatus(room: RoomRecord) {
    const nextStatus = room.status === 'available' ? 'interrupted' : 'available';
    setFeedback(null);
    setImpacted([]);
    try {
      const res = await apiRequest<{
        status: string;
        impacted: typeof impacted;
      }>(`/api/rooms/${room.room_id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          reason:
            nextStatus === 'interrupted'
              ? `${room.room_name} reported interrupted / unavailable`
              : undefined,
        }),
      });
      setImpacted(res.impacted || []);
      setFeedback(
        nextStatus === 'interrupted'
          ? `${room.room_name} marked interrupted. ${res.impacted.length} class/lab slot(s) need relocation.`
          : `${room.room_name} restored to available.`,
      );
      await loadRooms();
      onChanged?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update room status.');
    }
  }

  async function moveImpactedSlot(slotId: string, newRoomName: string) {
    await apiRequest(`/api/timetable/${slotId}/reassign-room`, {
      method: 'PATCH',
      body: JSON.stringify({ newRoomName }),
    });
    setImpacted((prev) => prev.filter((item) => item.slot_id !== slotId));
    setFeedback(`Class relocated to ${newRoomName}.`);
    onChanged?.();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Rooms &amp; Labs</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Classroom and laboratory capacities, lab specialization suitability, and live interruption status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadRooms}
            className="h-9 px-3 inline-flex items-center gap-1.5 text-sm font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          {user.userRole === 'admin' && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="h-9 px-4 inline-flex items-center gap-1.5 text-sm font-semibold btn-3d rounded-md whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add room / lab
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 text-sm bg-[#FFF7ED] text-[#9A3412] border border-[#FED7AA] rounded-md">
          {feedback}
        </div>
      )}

      {impacted.length > 0 && (
        <div className="bg-white border border-[#FED7AA] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#9A3412]">
            <AlertTriangle className="w-4 h-4" />
            Impacted classes/labs — choose compatible alternate room
          </div>
          <div className="divide-y divide-[#E2E6EC]">
            {impacted.map((item) => (
              <div key={item.slot_id} className="py-3 flex flex-col gap-2">
                <div className="text-xs text-[#0F172A]">
                  <span className="font-mono font-semibold">{item.course_code}</span> · {item.course_name} ·{' '}
                  {item.day_of_week} {item.start_time}–{item.end_time} · Requires{' '}
                  <strong>{item.class_size} seats</strong>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.alternates.length === 0 ? (
                    <span className="text-xs text-[#B91C1C]">
                      No free room meets the capacity and lab requirement for this time slot.
                    </span>
                  ) : (
                    item.alternates.slice(0, 4).map((alt) => (
                      <button
                        key={alt.room_id}
                        type="button"
                        onClick={() => moveImpactedSlot(item.slot_id, alt.room_name)}
                        className="h-8 px-3 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md"
                      >
                        Move to {alt.room_name} ({alt.capacity} seats)
                      </button>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="surface-3d rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Loading rooms and labs...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Room / Lab</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Size (Capacity)</th>
                  <th className="py-3 px-4">Suitable For</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Status</th>
                  {user.userRole !== 'student' && (
                    <th className="py-3 px-4 text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {rooms.map((rm) => {
                  const isSelected = selectedRoomId === rm.room_id;
                  return (
                  <tr
                    key={rm.room_id}
                    onClick={() => setSelectedRoomId(rm.room_id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="py-3 px-4 font-medium text-[#0F172A] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#64748B] shrink-0" />
                      <span className="font-mono">{rm.room_name}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#334155]">{rm.room_type}</td>
                    <td className="py-3 px-4 text-xs font-semibold tabular-nums text-[#0F172A]">
                      {rm.capacity} seats
                    </td>
                    <td className="py-3 px-4 text-xs text-[#475569]">{rm.suitable_for}</td>
                    <td className="py-3 px-4 text-xs text-[#334155]">{rm.department}</td>
                    <td className="py-3 px-4 text-xs font-semibold capitalize">
                      <span
                        className={
                          rm.status === 'available' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                        }
                      >
                        {rm.status}
                      </span>
                    </td>
                    {user.userRole !== 'student' && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => toggleRoomStatus(rm)}
                          className={`h-8 px-2.5 text-xs font-medium rounded-md border whitespace-nowrap ${
                            rm.status === 'available'
                              ? 'text-[#B45309] border-[#FDE68A] hover:bg-[#FFFBEB]'
                              : 'text-[#15803D] border-[#BBF7D0] hover:bg-[#F0FDF4]'
                          }`}
                        >
                          {rm.status === 'available' ? 'Mark interrupted' : 'Restore available'}
                        </button>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4">
          <div className="w-full max-w-md surface-3d rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#0F172A]">Add classroom or lab</h3>
              <button type="button" onClick={() => setShowAdd(false)} className="text-[#64748B]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddRoom} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Room / lab name</label>
                <input required value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="Lab C-208" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Type</label>
                  <select value={roomType} onChange={(e) => setRoomType(e.target.value as 'Lecture Hall' | 'Lab' | 'Seminar Room')} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                    <option value="Lecture Hall">Lecture Hall</option>
                    <option value="Lab">Lab</option>
                    <option value="Seminar Room">Seminar Room</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Capacity (seats)</label>
                  <input type="number" min={10} max={500} required value={capacity} onChange={(e) => setCapacity(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Department</label>
                <select value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white">
                  {DEPARTMENTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Suitable for which labs / subjects</label>
                <input required value={suitableFor} onChange={(e) => setSuitableFor(e.target.value)} placeholder="e.g., Systems Lab, Networking Lab, AI Computing" className="w-full h-9 px-3 text-sm border border-[#CBD5E1] rounded-md" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#E2E6EC]">
                <button type="button" onClick={() => setShowAdd(false)} className="h-9 px-4 text-sm text-[#475569]">Cancel</button>
                <button type="submit" className="h-9 px-4 text-sm font-semibold text-white bg-[#1D4ED8] rounded-md">Save room</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const LEAVE_CATEGORY_META: Record<
  LeaveCategory,
  { label: string; policy: string; textClass: string }
> = {
  sick: {
    label: 'Sick Leave',
    policy: 'Medical recovery or hospital visit. Auto-approved immediately and admin notified.',
    textClass: 'text-[#B91C1C]',
  },
  casual: {
    label: 'Casual Leave',
    policy: 'Planned personal or family commitments. Requires administrator permission before approval.',
    textClass: 'text-[#1D4ED8]',
  },
  emergency: {
    label: 'Emergency Leave',
    policy: 'Urgent same-day absence. High-priority alert sent directly to administrator.',
    textClass: 'text-[#B45309]',
  },
};

export function LeaveView({ user, onChanged }: { user: AuthUser; onChanged?: () => void }) {
  const [leaves, setLeaves] = useState<LeaveRequestRecord[]>([]);
  const [mySlots, setMySlots] = useState<TimetableSlot[]>([]);
  const [facultyOptions, setFacultyOptions] = useState<FacultyOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [leaveDate, setLeaveDate] = useState('2027-01-08');
  const [leaveCategory, setLeaveCategory] = useState<LeaveCategory>('sick');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LeaveCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [reason, setReason] = useState('');
  const [affectedSlotId, setAffectedSlotId] = useState('');
  const [substituteChoices, setSubstituteChoices] = useState<Record<string, string>>({});
  const [applyingSubKey, setApplyingSubKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackTone, setFeedbackTone] = useState<'success' | 'warning'>('success');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const lRes = await apiRequest<{ leaves: LeaveRequestRecord[] }>('/api/leaves');
      setLeaves(lRes.leaves);
      if (user.userRole === 'faculty') {
        const sRes = await apiRequest<{ slots: TimetableSlot[] }>('/api/timetable');
        setMySlots(sRes.slots);
      } else if (user.userRole === 'admin') {
        const dir = await apiRequest<{ faculty: FacultyOption[] }>('/api/faculty-directory');
        setFacultyOptions(dir.faculty);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to load leave requests.');
    } finally {
      setLoading(false);
    }
  }, [user.userRole]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const leaveStats = useMemo(() => {
    let sick = 0;
    let casual = 0;
    let emergency = 0;
    let aiApproved = 0;
    for (const l of leaves) {
      const cat = l.leave_category || 'casual';
      if (cat === 'sick') sick += 1;
      else if (cat === 'emergency') emergency += 1;
      else casual += 1;
      if (l.approval_source === 'ai_default') aiApproved += 1;
    }
    return { total: leaves.length, sick, casual, emergency, aiApproved };
  }, [leaves]);

  const filteredLeaves = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaves.filter((l) => {
      const cat = l.leave_category || 'casual';
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      if (!q) return true;
      return (
        l.leave_id.toLowerCase().includes(q) ||
        l.faculty_name.toLowerCase().includes(q) ||
        l.department.toLowerCase().includes(q) ||
        l.reason.toLowerCase().includes(q) ||
        (l.course_code || '').toLowerCase().includes(q) ||
        cat.includes(q)
      );
    });
  }, [leaves, categoryFilter, searchQuery]);

  async function handleSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiRequest<{
        leaveId: string;
        categoryLabel: string;
        status: string;
        aiNote: string;
      }>(
        '/api/leaves',
        {
          method: 'POST',
          body: JSON.stringify({
            leaveDate,
            leaveCategory,
            reason,
            affectedSlotId: affectedSlotId || null,
          }),
        },
      );
      setReason('');
      setAffectedSlotId('');
      if (res.status === 'pending') {
        setFeedbackTone('warning');
        setFeedback(
          `${res.categoryLabel} (${res.leaveId}) submitted for admin permission. It is not auto-approved — the administrator has been notified to review it.`,
        );
      } else {
        setFeedbackTone('success');
        setFeedback(
          `${res.categoryLabel} (${res.leaveId}): ${res.aiNote} Notification sent to administrator and faculty inbox.`,
        );
      }
      await loadData();
      onChanged?.();
    } catch (err) {
      setFeedbackTone('warning');
      setFeedback(err instanceof Error ? err.message : 'Unable to submit leave request.');
    }
  }

  async function handleReview(leave: LeaveRequestRecord, status: 'approved' | 'rejected') {
    setFeedback(null);
    try {
      const subId = substituteChoices[leave.leave_id] || null;
      await apiRequest(`/api/leaves/${leave.leave_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, substituteFacultyId: status === 'approved' ? subId : null }),
      });
      setFeedback(`Leave request ${leave.leave_id} marked ${status}.`);
      await loadData();
      onChanged?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update leave request.');
    }
  }

  async function handleApplyRecommendation(
    leave: LeaveRequestRecord,
    candidate: SubstituteRecommendation,
  ) {
    if (!leave.affected_slot_id) return;
    const key = `${leave.leave_id}:${candidate.faculty_id}`;
    setApplyingSubKey(key);
    setFeedback(null);
    try {
      await apiRequest('/api/substitutions/apply', {
        method: 'POST',
        body: JSON.stringify({
          slotId: leave.affected_slot_id,
          substituteFacultyId: candidate.faculty_id,
          leaveId: leave.leave_id,
          subDate: leave.leave_date,
        }),
      });
      setFeedback(
        `Timetable updated for ${leave.course_code || leave.affected_slot_id}: ${candidate.faculty_name} assigned (${candidate.compatibilityScore}% match).`,
      );
      await loadData();
      onChanged?.();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to assign substitute.');
    } finally {
      setApplyingSubKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E6EC] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Leave Management</h1>
        <p className="mt-1 text-sm text-[#475569]">
          {user.userRole === 'faculty'
            ? 'Sick and Emergency leaves are auto-approved by SmartSched AI with instant admin alerts. Casual leave requests require administrator permission.'
            : 'Approve or reject pending Casual leave requests, review AI auto-approved Sick and Emergency alerts, and manage substitute assignments.'}
        </p>
      </div>

      {/* Category Summary Strip (clickable to filter) */}
      <div className="surface-3d rounded-xl grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[var(--border-color)] overflow-hidden">
        {[
          { key: 'all' as const, label: 'All Leaves', count: leaveStats.total, cls: 'text-[var(--text-primary)]', sub: 'Total records' },
          { key: 'sick' as const, label: 'Sick Leave', count: leaveStats.sick, cls: 'text-[#B91C1C]', sub: 'AI auto-approved' },
          { key: 'casual' as const, label: 'Casual Leave', count: leaveStats.casual, cls: 'text-[#1D4ED8]', sub: 'Admin approval req.' },
          { key: 'emergency' as const, label: 'Emergency Leave', count: leaveStats.emergency, cls: 'text-[#B45309]', sub: 'AI auto-approved' },
        ].map((card) => {
          const active = categoryFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setCategoryFilter(card.key)}
              className={`px-4 py-3.5 text-left transition-colors ${
                active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-subtle)]'
              }`}
            >
              <div className="text-xs theme-text-muted">{card.label}</div>
              <div className={`mt-1 text-2xl font-bold tabular-nums ${card.cls}`}>{card.count}</div>
              <div className="text-[11px] theme-text-muted">{card.sub}</div>
            </button>
          );
        })}
        <div className="px-4 py-3.5 text-left col-span-2 md:col-span-1">
          <div className="text-xs theme-text-muted">AI Auto-Approved</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-[#15803D]">
            {leaveStats.aiApproved}
          </div>
          <div className="text-[11px] theme-text-muted">Admin notified</div>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 text-sm rounded-md border flex items-center justify-between gap-4 ${
            feedbackTone === 'warning'
              ? 'bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]'
              : 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
          }`}
        >
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss feedback">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {user.userRole === 'faculty' && (
        <form
          onSubmit={handleSubmitLeave}
          className="surface-3d rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">Submit Leave Request</h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                {LEAVE_CATEGORY_META[leaveCategory].policy}
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Select leave category"
              className="inline-flex items-center p-0.5 theme-subtle border theme-border rounded-md shrink-0"
            >
              {(['sick', 'casual', 'emergency'] as LeaveCategory[]).map((cat) => {
                const active = leaveCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setLeaveCategory(cat)}
                    className={`h-8 px-3 text-xs font-semibold rounded whitespace-nowrap transition-colors ${
                      active
                        ? 'theme-surface text-[var(--text-primary)] shadow-xs'
                        : 'theme-text-secondary hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cat === 'sick' ? 'Sick' : cat === 'casual' ? 'Casual' : 'Emergency'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Leave date</label>
              <input
                type="date"
                required
                value={leaveDate}
                onChange={(e) => setLeaveDate(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md"
              />
            </div>
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Affected class</label>
              <select
                value={affectedSlotId}
                onChange={(e) => setAffectedSlotId(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md bg-white"
              >
                <option value="">None / Full day</option>
                {mySlots.map((slot) => (
                  <option key={slot.slot_id} value={slot.slot_id}>
                    {slot.course_code} · {slot.day_of_week} {slot.start_time}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Reason</label>
              <input
                type="text"
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  leaveCategory === 'sick'
                    ? 'Medical appointment, fever recovery, etc.'
                    : leaveCategory === 'emergency'
                      ? 'Urgent family emergency, immediate travel, etc.'
                      : 'Personal work, conference, family event, etc.'
                }
                className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                className="w-full h-10 text-sm font-semibold btn-3d rounded-md whitespace-nowrap"
              >
                {leaveCategory === 'casual' ? 'Request approval' : 'Submit leave'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Category Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 theme-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search leave ID, faculty, reason..."
            className="h-9 w-64 pl-8 pr-3 text-xs bg-white border border-[#CBD5E1] rounded-md"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter leaves by category"
          className="inline-flex items-center p-0.5 theme-subtle border theme-border rounded-md"
        >
          {(['all', 'sick', 'casual', 'emergency'] as const).map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategoryFilter(cat)}
                className={`h-8 px-2.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  active
                    ? 'theme-surface text-[var(--text-primary)] shadow-xs'
                    : 'theme-text-secondary hover:text-[var(--text-primary)]'
                }`}
              >
                {cat === 'all' ? 'All' : cat === 'sick' ? 'Sick' : cat === 'casual' ? 'Casual' : 'Emergency'}
              </button>
            );
          })}
        </div>
      </div>

      <div className="surface-3d rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Loading leave requests...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">ID / Date</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Faculty</th>
                  <th className="py-3 px-4">Affected Class</th>
                  <th className="py-3 px-4">Reason &amp; AI Note</th>
                  <th className="py-3 px-4">Status</th>
                  {user.userRole === 'admin' && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {filteredLeaves.length === 0 ? (
                  <tr>
                    <td colSpan={user.userRole === 'admin' ? 7 : 6} className="py-10 text-center text-sm text-[#64748B]">
                      No leave requests match this category or search.
                    </td>
                  </tr>
                ) : (
                  filteredLeaves.map((l) => {
                    const cat = (l.leave_category || 'casual') as LeaveCategory;
                    const meta = LEAVE_CATEGORY_META[cat] || LEAVE_CATEGORY_META.casual;
                    return (
                      <tr key={l.leave_id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 text-xs tabular-nums whitespace-nowrap">
                          <div className="font-mono font-medium text-[#0F172A]">{l.leave_id}</div>
                          <div className="text-[#475569]">{formatDateOnly(l.leave_date)}</div>
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="font-medium text-[#0F172A]">{l.faculty_name}</div>
                          <div className="text-[#64748B]">{l.department}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#334155]">
                          {l.course_code ? (
                            <>
                              <span className="font-mono">{l.course_code}</span> · {l.course_name}
                            </>
                          ) : (
                            'General leave'
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#475569] max-w-md">
                          <div>{l.reason}</div>
                          {l.ai_note && (
                            <div className="mt-1 text-[#1D4ED8] font-medium">{l.ai_note}</div>
                          )}
                        {user.userRole === 'admin' &&
                          l.affected_slot_id &&
                          l.recommended_substitutes &&
                          l.recommended_substitutes.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-[#E2E6EC] space-y-1.5">
                              <div className="text-[11px] font-semibold text-[#0F172A] flex items-center gap-1">
                                <Sparkles className="w-3 h-3 text-[#1D4ED8]" />
                                AI Substitute Alternatives (subject + workload)
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {l.recommended_substitutes.slice(0, 3).map((cand) => {
                                  const key = `${l.leave_id}:${cand.faculty_id}`;
                                  return (
                                    <button
                                      key={cand.faculty_id}
                                      type="button"
                                      disabled={applyingSubKey === key}
                                      onClick={() => {
                                        if (l.status === 'pending') {
                                          setSubstituteChoices((prev) => ({
                                            ...prev,
                                            [l.leave_id]: cand.faculty_id,
                                          }));
                                          setFeedbackTone('warning');
                                          setFeedback(
                                            `Selected ${cand.faculty_name} for ${l.leave_id}. Click Approve to grant permission and update the timetable.`,
                                          );
                                        } else {
                                          handleApplyRecommendation(l, cand);
                                        }
                                      }}
                                      className="px-2 py-1 text-[11px] font-medium text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] disabled:opacity-60 rounded"
                                      title={
                                        l.status === 'pending'
                                          ? `Pre-select for approval (${cand.aiReason})`
                                          : cand.aiReason
                                      }
                                    >
                                      {cand.faculty_name} · {cand.compatibilityScore}% · load{' '}
                                      {cand.totalWorkload}
                                      {!cand.isAvailable ? ' (busy)' : ''}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold capitalize">
                        <span
                          className={
                            l.status === 'approved'
                              ? 'text-[#15803D]'
                              : l.status === 'rejected'
                                ? 'text-[#B91C1C]'
                                : 'text-[#B45309]'
                          }
                        >
                          {l.status === 'pending' ? 'Pending Admin' : l.status}
                        </span>
                        {l.approval_source === 'ai_default' && (
                          <div className="text-[#64748B] font-normal">AI default · Admin notified</div>
                        )}
                        {l.status === 'pending' && (
                          <div className="text-[#64748B] font-normal">Permission required</div>
                        )}
                      </td>
                      {user.userRole === 'admin' && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {l.status === 'pending' ? (
                            <div className="inline-flex items-center gap-2">
                              {l.affected_slot_id && (
                                <select
                                  aria-label="Choose substitute faculty"
                                  value={substituteChoices[l.leave_id] || ''}
                                  onChange={(e) =>
                                    setSubstituteChoices((prev) => ({
                                      ...prev,
                                      [l.leave_id]: e.target.value,
                                    }))
                                  }
                                  className="h-8 px-2 text-xs bg-white border border-[#CBD5E1] rounded-md"
                                >
                                  <option value="">No substitute</option>
                                  {facultyOptions
                                    .filter((f) => f.faculty_id !== l.faculty_id)
                                    .map((f) => (
                                      <option key={f.faculty_id} value={f.faculty_id}>
                                        Sub: {f.faculty_name}
                                      </option>
                                    ))}
                                </select>
                              )}
                              <button
                                type="button"
                                onClick={() => handleReview(l, 'approved')}
                                className="h-8 px-2.5 text-xs font-medium text-white bg-[#15803D] hover:bg-[#166534] rounded-md"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReview(l, 'rejected')}
                                className="h-8 px-2.5 text-xs font-medium text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEF2F2] rounded-md"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#64748B]">
                              {l.approval_source === 'ai_default' ? 'AI Approved' : 'Reviewed'}
                            </span>
                          )}
                        </td>
                      )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function SubstitutionsView({ user }: { user: AuthUser }) {
  const [subs, setSubs] = useState<SubstitutionRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ substitutions: SubstitutionRecord[] }>('/api/substitutions')
      .then((res) => setSubs(res.substitutions))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="border-b border-[#E2E6EC] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Substitutions</h1>
        <p className="mt-1 text-sm text-[#475569]">
          {user.userRole === 'student' && 'Approved substitute instructor assignments for your batch.'}
          {user.userRole === 'faculty' && 'Classes you are covering or covered for during approved leave.'}
          {user.userRole === 'admin' && 'All assigned faculty substitutions across departments.'}
        </p>
      </div>

      <div className="surface-3d rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Loading substitutions...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="py-3 px-4">Date / Window</th>
                  <th className="py-3 px-4">Course</th>
                  <th className="py-3 px-4">Original Instructor</th>
                  <th className="py-3 px-4">Substitute Instructor</th>
                  <th className="py-3 px-4">Room / Batch</th>
                  <th className="py-3 px-4">AI Match &amp; Rationale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EC]">
                {subs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                      No substitution assignments recorded yet.
                    </td>
                  </tr>
                ) : (
                  subs.map((s) => (
                    <tr key={s.sub_id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 text-xs tabular-nums">
                        <div className="font-medium text-[#0F172A]">{formatDateOnly(s.sub_date)}</div>
                        <div className="font-mono text-[#475569]">{s.time_window}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-[#0F172A]">{s.course_name}</div>
                        <div className="font-mono text-[#64748B]">{s.course_code}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#475569]">{s.original_faculty_name}</td>
                      <td className="py-3 px-4 text-xs font-medium text-[#1D4ED8]">{s.substitute_faculty_name}</td>
                      <td className="py-3 px-4 text-xs text-[#475569] font-mono">
                        {s.room} · {s.batch_id}
                      </td>
                      <td className="py-3 px-4 text-xs max-w-xs">
                        {typeof s.compatibility_score === 'number' ? (
                          <div className="space-y-0.5">
                            <div className="font-mono font-semibold text-[#15803D] tabular-nums">
                              {s.compatibility_score}% match
                              {typeof s.subject_match_score === 'number' &&
                              typeof s.workload_score === 'number'
                                ? ` · Subj ${s.subject_match_score} / Load ${s.workload_score}`
                                : ''}
                            </div>
                            {s.ai_reason && (
                              <div className="text-[#475569] leading-snug">{s.ai_reason}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[#64748B]">Manual assignment</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function NotificationsView({ onReadChange }: { onReadChange: () => void }) {
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: NotificationRecord[] }>('/api/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  async function markRead(id: string) {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await loadNotifications();
    onReadChange();
  }

  async function markAllRead() {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await loadNotifications();
    onReadChange();
  }

  const unreadCount = items.filter((i) => i.is_read === 0).length;
  const autoLeaveUnread = items.filter(
    (i) => i.is_read === 0 && i.category === 'AI Auto-Approved Leave',
  ).length;
  const filteredItems = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'unread') return items.filter((i) => i.is_read === 0);
    return items.filter((i) => i.category === filter);
  }, [items, filter]);

  const filterTabs = [
    { key: 'all', label: 'All', count: items.length },
    { key: 'unread', label: 'Unread', count: unreadCount },
    {
      key: 'AI Auto-Approved Leave',
      label: 'AI Auto-Approved Leaves',
      count: items.filter((i) => i.category === 'AI Auto-Approved Leave').length,
    },
    {
      key: 'Substitution',
      label: 'Substitutions',
      count: items.filter((i) => i.category === 'Substitution').length,
    },
    {
      key: 'Timetable',
      label: 'Timetable',
      count: items.filter((i) => i.category === 'Timetable').length,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E6EC] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Notifications</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Schedule updates, interruption alerts, AI auto-approved Sick/Emergency leaves, Casual leave approval requests, and credential notices.
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-md whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            Mark all read ({unreadCount})
          </button>
        )}
      </div>

      {autoLeaveUnread > 0 && (
        <div className="px-4 py-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] text-sm text-[#1E3A8A]">
          <span className="font-semibold">
            {autoLeaveUnread} unread AI auto-approved leave alert{autoLeaveUnread > 1 ? 's' : ''}
          </span>{' '}
          <span className="text-[#334155]">
            covering Sick and Emergency faculty absences. Casual leaves await administrator permission.
          </span>
        </div>
      )}

      <div
        role="tablist"
        aria-label="Filter notifications"
        className="flex flex-wrap items-center gap-1 p-1 theme-subtle border theme-border rounded-lg w-fit"
      >
        {filterTabs.map((tab) => {
          const active = filter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(tab.key)}
              className={`h-8 px-3 text-xs font-medium rounded-md whitespace-nowrap transition-colors tabular-nums ${
                active
                  ? 'theme-surface text-[var(--text-primary)] shadow-xs'
                  : 'theme-text-secondary hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      <div className="surface-3d rounded-xl divide-y divide-[var(--border-color)] overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Loading notifications...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No notifications match this filter.
          </div>
        ) : (
          filteredItems.map((n) => (
            <div
              key={n.notification_id}
              className={`p-5 flex items-start justify-between gap-4 transition-colors ${
                n.is_read === 0 ? 'bg-[#F8FAFC]' : 'bg-white'
              }`}
            >
              <div className="space-y-1">
                <div className="text-xs text-[#64748B]">
                  <span
                    className={`font-semibold ${
                      n.category === 'AI Auto-Approved Leave'
                        ? 'text-[#1D4ED8]'
                        : 'text-[#334155]'
                    }`}
                  >
                    {n.category}
                  </span>
                  <span> · </span>
                  <span className="tabular-nums">{formatDateTime(n.created_at)}</span>
                  {n.is_read === 0 && <span className="text-[#1D4ED8] font-semibold"> · Unread</span>}
                </div>
                <h3 className="text-sm font-semibold text-[#0F172A]">{n.title}</h3>
                <p className="text-sm text-[#475569]">{n.message}</p>
              </div>
              {n.is_read === 0 && (
                <button
                  type="button"
                  onClick={() => markRead(n.notification_id)}
                  className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0"
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// Read-only credential status view for faculty (no creation/change/regeneration controls)
export function FacultyCredentialStatusView({ user }: { user: AuthUser }) {
  const cred = user.credentialInfo;
  return (
    <div className="space-y-6 max-w-2xl">
      <div className="border-b border-[#E2E6EC] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Access Credential</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Read-only status for your administrator-issued faculty access key.
        </p>
      </div>

      <div className="surface-3d rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3 pb-4 border-b border-[#E2E6EC]">
          <KeyRound className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Admin-controlled key policy</h2>
            <p className="mt-1 text-xs text-[#475569] leading-relaxed">
              Faculty access keys cannot be created, changed, regenerated, or revoked by faculty
              members. Contact your institutional administrator if you believe your key has been
              exposed or needs replacement.
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
          <div>
            <dt className="text-xs text-[#64748B]">Faculty Account</dt>
            <dd className="mt-0.5 font-medium text-[#0F172A]">{user.userName}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Official Email</dt>
            <dd className="mt-0.5 font-medium text-[#0F172A]">{user.userEmail}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Credential ID</dt>
            <dd className="mt-0.5 font-mono text-[#0F172A]">{cred?.credentialId || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Key Status</dt>
            <dd className="mt-0.5 font-semibold text-[#15803D] capitalize">
              {cred?.keyStatus || 'Active'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Issued Date</dt>
            <dd className="mt-0.5 tabular-nums text-[#334155]">
              {formatDateTime(cred?.issuedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#64748B]">Last Successful Login</dt>
            <dd className="mt-0.5 tabular-nums text-[#334155]">
              {formatDateTime(cred?.lastLoginAt)}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

// Student-only self-service Change Password section inside Student Dashboard
export function StudentPasswordChangeView({ user }: { user: AuthUser }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    if (newPassword !== confirmPassword) {
      setStatus({ kind: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setStatus({ kind: 'ok', text: 'Password updated successfully.' });
    } catch (err) {
      setStatus({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-xl">
      <div className="border-b border-[#E2E6EC] pb-5">
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Change Password</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Update your password for {user.userEmail}. Your department ({user.department}) and role
          are read-only and managed by the administrator.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="surface-3d rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs text-[#475569] pb-3 border-b border-[#E2E6EC]">
          <ShieldCheck className="w-4 h-4 text-[#1D4ED8]" />
          <span>Passwords are stored as Argon2id hashes and never displayed after saving.</span>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#0F172A] mb-1">Current password</label>
          <input
            type={show ? 'text' : 'password'}
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F172A] mb-1">New password</label>
          <input
            type={show ? 'text' : 'password'}
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#0F172A] mb-1">Confirm new password</label>
          <input
            type={show ? 'text' : 'password'}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full h-10 px-3 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => setShow((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs text-[#475569] hover:text-[#0F172A]"
          >
            {show ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {show ? 'Hide passwords' : 'Show passwords'}
          </button>
          <span className="text-xs text-[#64748B]">10+ chars · A-Z, a-z, 0-9, symbol</span>
        </div>

        {status && (
          <div
            role="status"
            className={`p-3 text-sm rounded-md border ${
              status.kind === 'ok'
                ? 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]'
                : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
            }`}
          >
            {status.text}
          </div>
        )}

        <div className="pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="h-10 px-5 text-sm font-semibold btn-3d disabled:opacity-60 rounded-md"
          >
            {submitting ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </form>
    </div>
  );
}
