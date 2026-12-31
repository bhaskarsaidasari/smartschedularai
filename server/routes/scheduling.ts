import { Router } from 'express';
import { z } from 'zod';
import {
  createNotification,
  db,
  detectSlotConflicts,
  findAlternateRooms,
  findBestSubstituteFaculty,
  formatSectionLabel,
  makeId,
  planLabBatchSplit,
  rankSubstituteFaculty,
} from '../db.ts';
import type { RoomRow } from '../db.ts';
import {
  requireAuth,
  requireCsrf,
  requirePasswordChanged,
  requireRole,
} from '../middleware.ts';

export const schedulingRouter = Router();

// All scheduling routes require authentication, active password (for students), and CSRF on writes
schedulingRouter.use(requireAuth, requirePasswordChanged, requireCsrf);

const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical', 'Civil'] as const;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const createRoomSchema = z.object({
  roomName: z.string().trim().min(2).max(60),
  roomType: z.enum(['Lecture Hall', 'Lab', 'Seminar Room']),
  capacity: z.coerce.number().int().min(10).max(500),
  suitableFor: z.string().trim().min(2).max(240),
  department: z.enum(DEPARTMENTS),
});

const roomStatusSchema = z.object({
  status: z.enum(['available', 'maintenance', 'interrupted']),
  reason: z.string().trim().max(300).optional(),
});

const conflictCheckSchema = z.object({
  dayOfWeek: z.enum(DAYS),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  room: z.string().trim().min(2).max(60),
  facultyId: z.string().trim().optional(),
  slotType: z.enum(['Lecture', 'Lab', 'Seminar']),
  classSize: z.coerce.number().int().min(1).max(500),
  labRequirement: z.string().trim().max(120).optional().nullable(),
  courseName: z.string().trim().max(120).optional().nullable(),
  department: z.enum(DEPARTMENTS).optional().nullable(),
  excludeSlotId: z.string().trim().optional().nullable(),
});

const createSlotSchema = z.object({
  department: z.enum(DEPARTMENTS),
  year: z.coerce.number().int().min(1).max(4),
  semester: z.coerce.number().int().min(1).max(8),
  batchId: z.string().trim().min(2).max(40),
  dayOfWeek: z.enum(DAYS),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  courseCode: z.string().trim().min(2).max(20),
  courseName: z.string().trim().min(2).max(120),
  room: z.string().trim().min(2).max(60),
  facultyId: z.string().trim().min(2).max(40),
  slotType: z.enum(['Lecture', 'Lab', 'Seminar']),
  classSize: z.coerce.number().int().min(1).max(500).default(50),
  labRequirement: z.string().trim().max(120).optional().nullable(),
});

const interruptSlotSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});

const reassignRoomSchema = z.object({
  newRoomName: z.string().trim().min(2).max(60),
});

const generateTimetableSchema = z.object({
  department: z.enum(DEPARTMENTS),
  batchId: z.string().trim().min(2).max(40),
  year: z.coerce.number().int().min(1).max(4),
  semester: z.coerce.number().int().min(1).max(8),
  classSize: z.coerce.number().int().min(10).max(200),
  labSize: z.coerce.number().int().min(10).max(100),
});

const createLeaveSchema = z.object({
  leaveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  leaveCategory: z.enum(['sick', 'casual', 'emergency']).default('casual'),
  reason: z.string().trim().min(5).max(500),
  affectedSlotId: z.string().trim().optional().nullable(),
});

const LEAVE_CATEGORY_LABELS: Record<'sick' | 'casual' | 'emergency', string> = {
  sick: 'Sick Leave',
  casual: 'Casual Leave',
  emergency: 'Emergency Leave',
};

const reviewLeaveSchema = z.object({
  status: z.enum(['approved', 'rejected']),
  substituteFacultyId: z.string().trim().optional().nullable(),
});

const createSubstitutionSchema = z.object({
  slotId: z.string().trim().min(2),
  substituteFacultyId: z.string().trim().min(2),
  subDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  leaveId: z.string().trim().optional().nullable(),
});

// ROOMS & LAB CAPACITY DIRECTORY
schedulingRouter.get('/rooms', requireRole('admin', 'faculty'), (_req, res) => {
  const rooms = db
    .prepare(
      `SELECT room_id, room_name, room_type, capacity, suitable_for, department, status
       FROM rooms ORDER BY department ASC, room_type ASC, capacity ASC`,
    )
    .all();
  res.json({ rooms });
});

schedulingRouter.post('/rooms', requireRole('admin'), (req, res) => {
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid room name, type, capacity, suitability, and department.' });
    return;
  }
  const existing = db
    .prepare('SELECT room_id FROM rooms WHERE lower(room_name) = lower(?)')
    .get(parsed.data.roomName);
  if (existing) {
    res.status(409).json({ error: 'A room with this name already exists.' });
    return;
  }

  const roomId = makeId('RM');
  db.prepare(`
    INSERT INTO rooms (room_id, room_name, room_type, capacity, suitable_for, department, status)
    VALUES (?, ?, ?, ?, ?, ?, 'available')
  `).run(
    roomId,
    parsed.data.roomName,
    parsed.data.roomType,
    parsed.data.capacity,
    parsed.data.suitableFor,
    parsed.data.department,
  );
  res.status(201).json({ roomId });
});

schedulingRouter.patch('/rooms/:id/status', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = roomStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid room status.' });
    return;
  }
  const room = db.prepare('SELECT * FROM rooms WHERE room_id = ?').get(req.params.id) as RoomRow | undefined;
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }

  db.prepare('UPDATE rooms SET status = ? WHERE room_id = ?').run(parsed.data.status, room.room_id);

  let impacted: Array<{
    slot_id: string;
    course_code: string;
    course_name: string;
    day_of_week: string;
    start_time: string;
    end_time: string;
    class_size: number;
    alternates: Array<RoomRow & { fitScore: number; suitabilityNote: string }>;
  }> = [];

  if (parsed.data.status !== 'available') {
    const affectedSlots = db
      .prepare("SELECT * FROM timetables WHERE room = ? AND status != 'cancelled'")
      .all(room.room_name) as Array<{
        slot_id: string;
        department: string;
        course_code: string;
        course_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        slot_type: string;
        class_size: number;
        lab_requirement: string | null;
      }>;

    const reasonText =
      parsed.data.reason || `Room ${room.room_name} marked ${parsed.data.status}.`;
    for (const s of affectedSlots) {
      db.prepare("UPDATE timetables SET status = 'interrupted', interruption_reason = ? WHERE slot_id = ?").run(
        reasonText,
        s.slot_id,
      );
      const alternates = findAlternateRooms({
        dayOfWeek: s.day_of_week,
        startTime: s.start_time,
        endTime: s.end_time,
        slotType: s.slot_type,
        classSize: s.class_size,
        labRequirement: s.lab_requirement,
        courseName: s.course_name,
        department: s.department,
        excludeSlotId: s.slot_id,
        excludeRoomName: room.room_name,
      });
      impacted.push({
        slot_id: s.slot_id,
        course_code: s.course_code,
        course_name: s.course_name,
        day_of_week: s.day_of_week,
        start_time: s.start_time,
        end_time: s.end_time,
        class_size: s.class_size,
        alternates,
      });
    }

    createNotification({
      recipientRole: 'admin',
      category: 'Room Interruption',
      title: `${room.room_name} marked ${parsed.data.status}`,
      message: `${affectedSlots.length} scheduled class/lab slot(s) affected. ${reasonText}`,
    });
  }

  res.json({ ok: true, status: parsed.data.status, impacted });
});

// REAL-TIME CONFLICT & ALTERNATE ROOM CHECK
schedulingRouter.post('/timetable/check-conflict', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = conflictCheckSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid day, time window, room, type, and class size.' });
    return;
  }
  if (parsed.data.startTime >= parsed.data.endTime) {
    res.status(400).json({ error: 'End time must be after start time.' });
    return;
  }
  const result = detectSlotConflicts(parsed.data);
  res.json(result);
});

// TIMETABLE
schedulingRouter.get('/timetable', (req, res) => {
  const auth = req.auth!;
  const requestedDept =
    typeof req.query.department === 'string' && req.query.department.trim() !== ''
      ? req.query.department.trim()
      : null;

  const enrichWithConflicts = (
    rows: Array<Record<string, unknown>>,
  ) => {
    return rows.map((row) => {
      const slotId = String(row.slot_id);
      const status = String(row.status);
      const roomName = String(row.room);
      const classSize = Number(row.class_size || 50);
      const slotType = String(row.slot_type);
      const labReq = row.lab_requirement ? String(row.lab_requirement) : null;
      const courseName = String(row.course_name);
      const dayOfWeek = String(row.day_of_week);
      const startTime = String(row.start_time);
      const endTime = String(row.end_time);
      const department = String(row.department);

      const check = detectSlotConflicts({
        dayOfWeek,
        startTime,
        endTime,
        room: roomName,
        slotType,
        classSize,
        labRequirement: labReq,
        courseName,
        department,
        excludeSlotId: slotId,
      });

      const needsAlternates = status === 'interrupted' || check.hasConflict;
      const alternates = needsAlternates
        ? findAlternateRooms({
            dayOfWeek,
            startTime,
            endTime,
            slotType,
            classSize,
            labRequirement: labReq,
            courseName,
            department,
            excludeSlotId: slotId,
            excludeRoomName: roomName,
          })
        : [];

      const splitRecommended =
        slotType === 'Lab' && classSize >= 20 && (check.hasConflict || status === 'interrupted') && alternates.length === 0;

      return {
        ...row,
        has_conflict: check.hasConflict,
        conflict_reasons: check.reasons,
        suggested_alternates: alternates.slice(0, 4),
        split_recommended: splitRecommended,
      };
    });
  };

  // Enforce strict department isolation for students
  if (auth.userRole === 'student') {
    if (requestedDept && requestedDept !== 'all' && requestedDept !== auth.department) {
      res.status(403).json({ error: 'Students can only access their own department timetable.' });
      return;
    }
    const sec = auth.section || auth.batchId || 'Sec-A';
    const rows = db
      .prepare(
        `SELECT t.*, f.faculty_name, ofac.faculty_name as original_faculty_name,
                r.capacity as room_capacity, r.suitable_for as room_suitable_for, r.room_type
         FROM timetables t
         JOIN faculty f ON f.faculty_id = t.faculty_id
         LEFT JOIN faculty ofac ON ofac.faculty_id = t.original_faculty_id
         LEFT JOIN rooms r ON r.room_name = t.room
         WHERE t.department = ? AND t.year = ? AND (t.batch_id = ? OR t.batch_id LIKE ?)
         ORDER BY
           CASE t.day_of_week
             WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
             WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 ELSE 6
           END, t.start_time ASC`,
      )
      .all(auth.department, auth.year, sec, `${sec}-%`) as Array<Record<string, unknown>>;
    res.json({ slots: enrichWithConflicts(rows) });
    return;
  }

  if (auth.userRole === 'faculty') {
    const rows = db
      .prepare(
        `SELECT t.*, f.faculty_name, ofac.faculty_name as original_faculty_name,
                r.capacity as room_capacity, r.suitable_for as room_suitable_for, r.room_type
         FROM timetables t
         JOIN faculty f ON f.faculty_id = t.faculty_id
         LEFT JOIN faculty ofac ON ofac.faculty_id = t.original_faculty_id
         LEFT JOIN rooms r ON r.room_name = t.room
         WHERE t.faculty_id = ?
            OR t.original_faculty_id = ?
            OR t.slot_id IN (SELECT slot_id FROM substitutions WHERE substitute_faculty_id = ? AND status = 'assigned')
         ORDER BY
           CASE t.day_of_week
             WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
             WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 ELSE 6
           END, t.start_time ASC`,
      )
      .all(auth.userId, auth.userId, auth.userId) as Array<Record<string, unknown>>;
    res.json({ slots: enrichWithConflicts(rows) });
    return;
  }

  // Admin can view all departments with optional filter
  const where = requestedDept && requestedDept !== 'all' ? 'WHERE t.department = ?' : '';
  const params = requestedDept && requestedDept !== 'all' ? [requestedDept] : [];
  const rows = db
    .prepare(
      `SELECT t.*, f.faculty_name, ofac.faculty_name as original_faculty_name,
              r.capacity as room_capacity, r.suitable_for as room_suitable_for, r.room_type
       FROM timetables t
       JOIN faculty f ON f.faculty_id = t.faculty_id
       LEFT JOIN faculty ofac ON ofac.faculty_id = t.original_faculty_id
       LEFT JOIN rooms r ON r.room_name = t.room
       ${where}
       ORDER BY t.department ASC,
         CASE t.day_of_week
           WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
           WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 ELSE 6
         END, t.start_time ASC`,
    )
    .all(...params) as Array<Record<string, unknown>>;
  res.json({ slots: enrichWithConflicts(rows) });
});

schedulingRouter.post('/timetable', requireRole('admin'), (req, res) => {
  const parsed = createSlotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid timetable slot details including class size.' });
    return;
  }
  if (parsed.data.startTime >= parsed.data.endTime) {
    res.status(400).json({ error: 'End time must be after start time.' });
    return;
  }
  const faculty = db
    .prepare('SELECT faculty_id, faculty_name FROM faculty WHERE faculty_id = ?')
    .get(parsed.data.facultyId) as { faculty_id: string; faculty_name: string } | undefined;
  if (!faculty) {
    res.status(404).json({ error: 'Assigned faculty member not found.' });
    return;
  }

  const check = detectSlotConflicts({
    dayOfWeek: parsed.data.dayOfWeek,
    startTime: parsed.data.startTime,
    endTime: parsed.data.endTime,
    room: parsed.data.room,
    facultyId: parsed.data.facultyId,
    slotType: parsed.data.slotType,
    classSize: parsed.data.classSize,
    labRequirement: parsed.data.labRequirement,
    courseName: parsed.data.courseName,
    department: parsed.data.department,
  });

  if (check.hasConflict) {
    res.status(409).json({
      error: check.reasons[0],
      reasons: check.reasons,
      alternates: check.alternates,
    });
    return;
  }

  const slotId = makeId('SLT');
  db.prepare(`
    INSERT INTO timetables (
      slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
      course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
  `).run(
    slotId,
    parsed.data.department,
    parsed.data.year,
    parsed.data.semester,
    formatSectionLabel(parsed.data.batchId),
    parsed.data.dayOfWeek,
    parsed.data.startTime,
    parsed.data.endTime,
    parsed.data.courseCode.toUpperCase(),
    parsed.data.courseName,
    parsed.data.room,
    parsed.data.facultyId,
    parsed.data.slotType,
    parsed.data.classSize,
    parsed.data.labRequirement || null,
  );

  createNotification({
    recipientRole: 'student',
    department: parsed.data.department,
    category: 'Timetable',
    title: `New class scheduled: ${parsed.data.courseCode.toUpperCase()}`,
    message: `${parsed.data.courseName} (${parsed.data.classSize} students) on ${parsed.data.dayOfWeek} (${parsed.data.startTime}–${parsed.data.endTime}) in ${parsed.data.room}.`,
  });

  res.status(201).json({ slotId });
});

const planSplitSchema = z.object({
  dayOfWeek: z.enum(DAYS),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  department: z.enum(DEPARTMENTS),
  batchId: z.string().trim().min(2).max(40),
  courseCode: z.string().trim().max(20).optional().nullable(),
  courseName: z.string().trim().max(120).optional().nullable(),
  labRequirement: z.string().trim().max(120).optional().nullable(),
  classSize: z.coerce.number().int().min(2).max(500),
  labAName: z.string().trim().max(120).optional().nullable(),
  labBName: z.string().trim().max(120).optional().nullable(),
  primaryFacultyId: z.string().trim().optional().nullable(),
  excludeSlotId: z.string().trim().optional().nullable(),
});

// Preview parallel 2-batch lab split (2 compatible labs + 2 distinct available faculty)
schedulingRouter.post('/timetable/plan-split', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = planSplitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid lab details, time window, and total class size.' });
    return;
  }
  if (parsed.data.startTime >= parsed.data.endTime) {
    res.status(400).json({ error: 'End time must be after start time.' });
    return;
  }
  const plan = planLabBatchSplit(parsed.data);
  res.json(plan);
});

const splitLabSchema = z.object({
  slotId: z.string().trim().optional().nullable(),
  department: z.enum(DEPARTMENTS),
  year: z.coerce.number().int().min(1).max(4),
  semester: z.coerce.number().int().min(1).max(8),
  baseBatchId: z.string().trim().min(2).max(40),
  dayOfWeek: z.enum(DAYS),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  batch1: z.object({
    courseCode: z.string().trim().min(2).max(24),
    courseName: z.string().trim().min(2).max(120),
    room: z.string().trim().min(2).max(60),
    facultyId: z.string().trim().min(2).max(40),
    classSize: z.coerce.number().int().min(1).max(300),
    labRequirement: z.string().trim().max(120).optional().nullable(),
  }),
  batch2: z.object({
    courseCode: z.string().trim().min(2).max(24),
    courseName: z.string().trim().min(2).max(120),
    room: z.string().trim().min(2).max(60),
    facultyId: z.string().trim().min(2).max(40),
    classSize: z.coerce.number().int().min(1).max(300),
    labRequirement: z.string().trim().max(120).optional().nullable(),
  }),
});

// Commit parallel 2-batch lab split (e.g., Batch 1 -> CN Lab, Batch 2 -> OS Lab)
schedulingRouter.post('/timetable/split-lab', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = splitLabSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid details for both lab batches.' });
    return;
  }
  const { slotId, department, year, semester, baseBatchId, dayOfWeek, startTime, endTime, batch1, batch2 } = parsed.data;
  if (startTime >= endTime) {
    res.status(400).json({ error: 'End time must be after start time.' });
    return;
  }
  if (batch1.room.toLowerCase() === batch2.room.toLowerCase()) {
    res.status(400).json({ error: 'Batch 1 and Batch 2 must use two different lab rooms.' });
    return;
  }
  if (batch1.facultyId === batch2.facultyId) {
    res.status(400).json({ error: 'Batch 1 and Batch 2 must be assigned to two different available faculty members.' });
    return;
  }

  if (slotId) {
    const existing = db.prepare('SELECT slot_id, faculty_id FROM timetables WHERE slot_id = ?').get(slotId) as
      | { slot_id: string; faculty_id: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Original lab slot not found.' });
      return;
    }
    if (req.auth!.userRole === 'faculty' && existing.faculty_id !== req.auth!.userId) {
      res.status(403).json({ error: 'Faculty can only split their own lab classes.' });
      return;
    }
  }

  const check1 = detectSlotConflicts({
    dayOfWeek,
    startTime,
    endTime,
    room: batch1.room,
    facultyId: batch1.facultyId,
    slotType: 'Lab',
    classSize: batch1.classSize,
    labRequirement: batch1.labRequirement || batch1.courseName,
    courseName: batch1.courseName,
    department,
    excludeSlotId: slotId || null,
  });
  if (check1.hasConflict) {
    res.status(409).json({ error: `Batch 1 conflict: ${check1.reasons[0]}` });
    return;
  }

  const check2 = detectSlotConflicts({
    dayOfWeek,
    startTime,
    endTime,
    room: batch2.room,
    facultyId: batch2.facultyId,
    slotType: 'Lab',
    classSize: batch2.classSize,
    labRequirement: batch2.labRequirement || batch2.courseName,
    courseName: batch2.courseName,
    department,
    excludeSlotId: slotId || null,
  });
  if (check2.hasConflict) {
    res.status(409).json({ error: `Batch 2 conflict: ${check2.reasons[0]}` });
    return;
  }

  const fac1 = db.prepare('SELECT faculty_name FROM faculty WHERE faculty_id = ?').get(batch1.facultyId) as
    | { faculty_name: string }
    | undefined;
  const fac2 = db.prepare('SELECT faculty_name FROM faculty WHERE faculty_id = ?').get(batch2.facultyId) as
    | { faculty_name: string }
    | undefined;
  if (!fac1 || !fac2) {
    res.status(404).json({ error: 'One or both selected faculty members were not found.' });
    return;
  }

  const cleanBatch = formatSectionLabel(baseBatchId.trim().replace(/-B[12]$/i, ''));
  const batch1Id = `${cleanBatch}-B1`;
  const batch2Id = `${cleanBatch}-B2`;
  const slot1Id = slotId || makeId('SLT');
  const slot2Id = makeId('SLT');

  if (slotId) {
    db.prepare(
      `UPDATE timetables
       SET department = ?, year = ?, semester = ?, batch_id = ?, day_of_week = ?, start_time = ?, end_time = ?,
           course_code = ?, course_name = ?, room = ?, faculty_id = ?, slot_type = 'Lab',
           status = 'scheduled', class_size = ?, lab_requirement = ?, interruption_reason = NULL
       WHERE slot_id = ?`,
    ).run(
      department,
      year,
      semester,
      batch1Id,
      dayOfWeek,
      startTime,
      endTime,
      batch1.courseCode.toUpperCase(),
      batch1.courseName,
      batch1.room,
      batch1.facultyId,
      batch1.classSize,
      batch1.labRequirement || batch1.courseName,
      slot1Id,
    );
  } else {
    db.prepare(
      `INSERT INTO timetables (
         slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
         course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Lab', 'scheduled', ?, ?)`,
    ).run(
      slot1Id,
      department,
      year,
      semester,
      batch1Id,
      dayOfWeek,
      startTime,
      endTime,
      batch1.courseCode.toUpperCase(),
      batch1.courseName,
      batch1.room,
      batch1.facultyId,
      batch1.classSize,
      batch1.labRequirement || batch1.courseName,
    );
  }

  db.prepare(
    `INSERT INTO timetables (
       slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
       course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Lab', 'scheduled', ?, ?)`,
  ).run(
    slot2Id,
    department,
    year,
    semester,
    batch2Id,
    dayOfWeek,
    startTime,
    endTime,
    batch2.courseCode.toUpperCase(),
    batch2.courseName,
    batch2.room,
    batch2.facultyId,
    batch2.classSize,
    batch2.labRequirement || batch2.courseName,
  );

  const summary = `${batch1Id}: ${batch1.courseName} in ${batch1.room} (${fac1.faculty_name}, ${batch1.classSize} students) | ${batch2Id}: ${batch2.courseName} in ${batch2.room} (${fac2.faculty_name}, ${batch2.classSize} students)`;
  createNotification({
    recipientRole: 'admin',
    category: 'Lab Batch Split',
    title: `Lab split into 2 parallel batches (${cleanBatch})`,
    message: `${dayOfWeek} ${startTime}–${endTime}: ${summary}`,
  });
  createNotification({
    recipientId: batch1.facultyId,
    recipientRole: 'faculty',
    department,
    category: 'Lab Batch Split',
    title: `Assigned ${batch1.courseName} (${batch1Id})`,
    message: `${dayOfWeek} ${startTime}–${endTime} in ${batch1.room} for ${batch1.classSize} students.`,
  });
  createNotification({
    recipientId: batch2.facultyId,
    recipientRole: 'faculty',
    department,
    category: 'Lab Batch Split',
    title: `Assigned ${batch2.courseName} (${batch2Id})`,
    message: `${dayOfWeek} ${startTime}–${endTime} in ${batch2.room} for ${batch2.classSize} students.`,
  });
  createNotification({
    recipientRole: 'student',
    department,
    category: 'Lab Batch Split',
    title: `Lab split into 2 batches for ${cleanBatch}`,
    message: `${dayOfWeek} ${startTime}–${endTime}: ${summary}`,
  });

  res.status(201).json({
    ok: true,
    batch1SlotId: slot1Id,
    batch2SlotId: slot2Id,
    batch1Id,
    batch2Id,
    summary,
  });
});

// Mark a class or lab interrupted & return compatible alternate rooms with sufficient size
schedulingRouter.post('/timetable/:id/interrupt', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = interruptSlotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a short reason for the interruption.' });
    return;
  }

  const slot = db.prepare('SELECT * FROM timetables WHERE slot_id = ?').get(req.params.id) as
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        course_code: string;
        course_name: string;
        room: string;
        faculty_id: string;
        slot_type: string;
        class_size: number;
        lab_requirement: string | null;
      }
    | undefined;
  if (!slot) {
    res.status(404).json({ error: 'Timetable slot not found.' });
    return;
  }
  if (req.auth!.userRole === 'faculty' && slot.faculty_id !== req.auth!.userId) {
    res.status(403).json({ error: 'Faculty can only report interruptions for their own classes.' });
    return;
  }

  db.prepare("UPDATE timetables SET status = 'interrupted', interruption_reason = ? WHERE slot_id = ?").run(
    parsed.data.reason,
    slot.slot_id,
  );

  const alternates = findAlternateRooms({
    dayOfWeek: slot.day_of_week,
    startTime: slot.start_time,
    endTime: slot.end_time,
    slotType: slot.slot_type,
    classSize: slot.class_size,
    labRequirement: slot.lab_requirement,
    courseName: slot.course_name,
    department: slot.department,
    excludeSlotId: slot.slot_id,
    excludeRoomName: slot.room,
  });

  createNotification({
    recipientRole: 'admin',
    category: 'Class Interruption',
    title: `${slot.course_code} interrupted in ${slot.room}`,
    message: `${parsed.data.reason}. ${alternates.length} compatible alternate room(s) found for ${slot.class_size} students (${slot.slot_type}).`,
  });

  res.json({
    ok: true,
    alternates,
  });
});

// Relocate a conflicted or interrupted class/lab to a compatible alternate room
schedulingRouter.patch('/timetable/:id/reassign-room', requireRole('admin', 'faculty'), (req, res) => {
  const parsed = reassignRoomSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a valid alternate room.' });
    return;
  }

  const slot = db.prepare('SELECT * FROM timetables WHERE slot_id = ?').get(req.params.id) as
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        course_code: string;
        course_name: string;
        room: string;
        faculty_id: string;
        slot_type: string;
        class_size: number;
        lab_requirement: string | null;
      }
    | undefined;
  if (!slot) {
    res.status(404).json({ error: 'Timetable slot not found.' });
    return;
  }
  if (req.auth!.userRole === 'faculty' && slot.faculty_id !== req.auth!.userId) {
    res.status(403).json({ error: 'Faculty can only relocate their own classes.' });
    return;
  }

  const check = detectSlotConflicts({
    dayOfWeek: slot.day_of_week,
    startTime: slot.start_time,
    endTime: slot.end_time,
    room: parsed.data.newRoomName,
    slotType: slot.slot_type,
    classSize: slot.class_size,
    labRequirement: slot.lab_requirement,
    courseName: slot.course_name,
    department: slot.department,
    excludeSlotId: slot.slot_id,
  });

  if (check.hasConflict) {
    res.status(409).json({
      error: check.reasons[0],
      reasons: check.reasons,
      alternates: check.alternates,
    });
    return;
  }

  const oldRoom = slot.room;
  db.prepare(
    "UPDATE timetables SET room = ?, status = 'scheduled', interruption_reason = NULL WHERE slot_id = ?",
  ).run(parsed.data.newRoomName, slot.slot_id);

  createNotification({
    recipientRole: 'student',
    department: slot.department,
    category: 'Room Change',
    title: `${slot.course_code} relocated to ${parsed.data.newRoomName}`,
    message: `Moved from ${oldRoom} to ${parsed.data.newRoomName} on ${slot.day_of_week} (${slot.start_time}–${slot.end_time}). Capacity sufficient for ${slot.class_size} students.`,
  });

  createNotification({
    recipientRole: 'admin',
    category: 'Room Change',
    title: `${slot.course_code} moved to alternate room`,
    message: `Reassigned from ${oldRoom} to ${parsed.data.newRoomName} (${slot.class_size} seats required).`,
  });

  res.json({ ok: true, oldRoom, newRoom: parsed.data.newRoomName });
});

// Auto-generate a conflict-free timetable block for a department & batch
schedulingRouter.post('/timetable/generate', requireRole('admin'), (req, res) => {
  const parsed = generateTimetableSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid department, batch, year, semester, class size, and lab size.' });
    return;
  }

  const { department, batchId, year, semester, classSize, labSize } = parsed.data;
  const deptFaculty = db
    .prepare(
      `SELECT faculty_id, faculty_name FROM faculty
       WHERE account_status = 'active'
       ORDER BY CASE WHEN department = ? THEN 0 ELSE 1 END, faculty_name ASC`,
    )
    .all(department) as Array<{ faculty_id: string; faculty_name: string }>;

  if (deptFaculty.length === 0) {
    res.status(400).json({ error: 'No active faculty accounts available to generate a timetable.' });
    return;
  }

  const templates: Array<{ code: string; name: string; type: 'Lecture' | 'Lab' | 'Seminar'; size: number; labReq: string | null; durationHrs: number }> = [
    {
      code: `${department.slice(0, 2).toUpperCase()}${semester}01`,
      name: department === 'Computer Science' ? 'Operating Systems' : department === 'Electronics' ? 'Analog Circuits' : department === 'Mechanical' ? 'Fluid Mechanics' : 'Structural Analysis',
      type: 'Lecture',
      size: classSize,
      labReq: null,
      durationHrs: 1,
    },
    {
      code: `${department.slice(0, 2).toUpperCase()}${semester}02`,
      name: department === 'Computer Science' ? 'Computer Networks' : department === 'Electronics' ? 'Microcontrollers' : department === 'Mechanical' ? 'Heat Transfer' : 'Geotechnical Engineering',
      type: 'Lecture',
      size: classSize,
      labReq: null,
      durationHrs: 1,
    },
    {
      code: `${department.slice(0, 2).toUpperCase()}${semester}11`,
      name: department === 'Computer Science' ? 'AI Computing Lab' : department === 'Electronics' ? 'VLSI Lab' : department === 'Mechanical' ? 'CAD Simulation Lab' : 'Materials Testing Lab',
      type: 'Lab',
      size: labSize,
      labReq: department === 'Computer Science' ? 'Systems Lab' : department === 'Electronics' ? 'VLSI Lab' : department === 'Mechanical' ? 'CAD Simulation' : 'General Computing',
      durationHrs: 2,
    },
  ];

  const windows1h: Array<[string, string]> = [
    ['09:00', '10:00'],
    ['10:15', '11:15'],
    ['11:30', '12:30'],
    ['14:00', '15:00'],
    ['15:15', '16:15'],
  ];
  const windows2h: Array<[string, string]> = [
    ['14:00', '16:00'],
    ['10:15', '12:15'],
    ['09:00', '11:00'],
  ];

  const created: Array<{ slotId: string; courseCode: string; room: string; day: string; time: string; size: number }> = [];
  const skipped: string[] = [];

  for (let i = 0; i < templates.length; i += 1) {
    const tpl = templates[i];
    const faculty = deptFaculty[i % deptFaculty.length];
    const windows = tpl.durationHrs === 2 ? windows2h : windows1h;
    let placed = false;

    for (const day of ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Monday'] as const) {
      if (placed) break;
      for (const [startTime, endTime] of windows) {
        const freeRooms = findAlternateRooms({
          dayOfWeek: day,
          startTime,
          endTime,
          slotType: tpl.type,
          classSize: tpl.size,
          labRequirement: tpl.labReq,
          courseName: tpl.name,
          department,
        });
        if (freeRooms.length === 0) continue;

        const chosenRoom = freeRooms[0];
        const check = detectSlotConflicts({
          dayOfWeek: day,
          startTime,
          endTime,
          room: chosenRoom.room_name,
          facultyId: faculty.faculty_id,
          slotType: tpl.type,
          classSize: tpl.size,
          labRequirement: tpl.labReq,
          courseName: tpl.name,
          department,
        });
        if (check.hasConflict) continue;

        const slotId = makeId('SLT');
        db.prepare(`
          INSERT INTO timetables (
            slot_id, department, year, semester, batch_id, day_of_week, start_time, end_time,
            course_code, course_name, room, faculty_id, slot_type, status, class_size, lab_requirement
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
        `).run(
          slotId,
          department,
          year,
          semester,
          formatSectionLabel(batchId),
          day,
          startTime,
          endTime,
          tpl.code,
          tpl.name,
          chosenRoom.room_name,
          faculty.faculty_id,
          tpl.type,
          tpl.size,
          tpl.labReq,
        );
        created.push({
          slotId,
          courseCode: tpl.code,
          room: chosenRoom.room_name,
          day,
          time: `${startTime}–${endTime}`,
          size: tpl.size,
        });
        placed = true;
        break;
      }
    }
    if (!placed) {
      skipped.push(`${tpl.code} (${tpl.name}, ${tpl.size} seats)`);
    }
  }

  createNotification({
    recipientRole: 'admin',
    category: 'Timetable Generated',
    title: `Conflict-free timetable generated for ${formatSectionLabel(batchId)}`,
    message: `Scheduled ${created.length} class/lab slot(s) matched to room sizes and lab suitability.${skipped.length > 0 ? ` Could not place: ${skipped.join(', ')}.` : ''}`,
  });

  res.status(201).json({ created, skipped });
});

// Faculty options for admin substitution dropdown (no credential fields exposed)
schedulingRouter.get('/faculty-directory', requireRole('admin'), (_req, res) => {
  const rows = db
    .prepare(
      `SELECT faculty_id, faculty_name, department, expertise
       FROM faculty WHERE account_status = 'active' ORDER BY faculty_name ASC`,
    )
    .all();
  res.json({ faculty: rows });
});

// LEAVE MANAGEMENT (Faculty & Admin only)
schedulingRouter.get('/leaves', requireRole('faculty', 'admin'), (req, res) => {
  const auth = req.auth!;
  const rawCat = typeof req.query.category === 'string' ? req.query.category.toLowerCase() : '';
  const validCat = rawCat === 'sick' || rawCat === 'casual' || rawCat === 'emergency' ? rawCat : null;

  if (auth.userRole === 'faculty') {
    const sql = validCat
      ? `SELECT l.*, t.course_code, t.course_name, t.day_of_week, t.start_time, t.end_time
         FROM leave_requests l
         LEFT JOIN timetables t ON t.slot_id = l.affected_slot_id
         WHERE l.faculty_id = ? AND l.leave_category = ?
         ORDER BY l.created_at DESC`
      : `SELECT l.*, t.course_code, t.course_name, t.day_of_week, t.start_time, t.end_time
         FROM leave_requests l
         LEFT JOIN timetables t ON t.slot_id = l.affected_slot_id
         WHERE l.faculty_id = ?
         ORDER BY l.created_at DESC`;
    const rows = validCat ? db.prepare(sql).all(auth.userId, validCat) : db.prepare(sql).all(auth.userId);
    res.json({ leaves: rows });
    return;
  }

  const adminSql = validCat
    ? `SELECT l.*, t.course_code, t.course_name, t.day_of_week, t.start_time, t.end_time,
              t.room, t.batch_id, t.lab_requirement
       FROM leave_requests l
       LEFT JOIN timetables t ON t.slot_id = l.affected_slot_id
       WHERE l.leave_category = ?
       ORDER BY CASE l.status WHEN 'pending' THEN 0 ELSE 1 END, l.created_at DESC`
    : `SELECT l.*, t.course_code, t.course_name, t.day_of_week, t.start_time, t.end_time,
              t.room, t.batch_id, t.lab_requirement
       FROM leave_requests l
       LEFT JOIN timetables t ON t.slot_id = l.affected_slot_id
       ORDER BY CASE l.status WHEN 'pending' THEN 0 ELSE 1 END, l.created_at DESC`;

  const rows = (validCat ? db.prepare(adminSql).all(validCat) : db.prepare(adminSql).all()) as Array<
    Record<string, unknown>
  >;

  const enriched = rows.map((row) => {
    const slotId = row.affected_slot_id ? String(row.affected_slot_id) : null;
    if (!slotId || !row.day_of_week) {
      return { ...row, recommended_substitutes: [] };
    }
    const ranked = rankSubstituteFaculty({
      originalFacultyId: String(row.faculty_id),
      department: String(row.department),
      courseName: row.course_name ? String(row.course_name) : null,
      courseCode: row.course_code ? String(row.course_code) : null,
      labRequirement: row.lab_requirement ? String(row.lab_requirement) : null,
      dayOfWeek: String(row.day_of_week),
      startTime: String(row.start_time),
      endTime: String(row.end_time),
      excludeSlotId: slotId,
    });
    return { ...row, recommended_substitutes: ranked.slice(0, 4) };
  });

  res.json({ leaves: enriched });
});

// Default AI auto-approval on faculty leave requests with subject-compatible & workload-balanced substitution
schedulingRouter.post('/leaves', requireRole('faculty'), (req, res) => {
  const parsed = createLeaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid leave date and reason.' });
    return;
  }
  const auth = req.auth!;
  const leaveId = makeId('LV');
  const now = new Date().toISOString();

  let affectedSlot:
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        course_code: string;
        course_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        room: string;
        class_size: number;
        lab_requirement: string | null;
      }
    | undefined;

  if (parsed.data.affectedSlotId) {
    affectedSlot = db
      .prepare('SELECT * FROM timetables WHERE slot_id = ? AND faculty_id = ?')
      .get(parsed.data.affectedSlotId, auth.userId) as typeof affectedSlot;
  }

  // Rank all alternatives by subject compatibility, workload balance, and slot availability
  const candidates = affectedSlot
    ? rankSubstituteFaculty({
        originalFacultyId: auth.userId,
        department: affectedSlot.department,
        courseName: affectedSlot.course_name,
        courseCode: affectedSlot.course_code,
        labRequirement: affectedSlot.lab_requirement,
        dayOfWeek: affectedSlot.day_of_week,
        startTime: affectedSlot.start_time,
        endTime: affectedSlot.end_time,
        excludeSlotId: affectedSlot.slot_id,
      })
    : [];

  const autoSub = affectedSlot ? candidates.find((c) => c.isAvailable) ?? null : null;
  const leaveCategory = parsed.data.leaveCategory;
  const categoryLabel = LEAVE_CATEGORY_LABELS[leaveCategory];
  const requiresAdminApproval = leaveCategory === 'casual';

  if (requiresAdminApproval) {
    const aiNote = affectedSlot
      ? autoSub
        ? `Admin permission required (${categoryLabel}). Not auto-approved. Recommended substitute ready: ${autoSub.faculty_name} (${autoSub.compatibilityScore}% match · ${autoSub.aiReason}).`
        : `Admin permission required (${categoryLabel}). Not auto-approved. No free substitute found for ${affectedSlot.course_code}; administrator review required.`
      : `Admin permission required (${categoryLabel}). Not auto-approved.`;

    db.prepare(`
      INSERT INTO leave_requests (
        leave_id, faculty_id, faculty_name, department, leave_date, leave_category, reason, affected_slot_id,
        status, reviewed_by_admin_id, approval_source, ai_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, 'manual', ?, ?, ?)
    `).run(
      leaveId,
      auth.userId,
      auth.userName,
      auth.department || 'General',
      parsed.data.leaveDate,
      leaveCategory,
      parsed.data.reason,
      affectedSlot?.slot_id ?? null,
      aiNote,
      now,
      now,
    );

    createNotification({
      recipientRole: 'admin',
      category: 'Leave Request',
      title: `Admin permission requested: ${categoryLabel} for ${auth.userName}`,
      message: `${leaveId} (${parsed.data.leaveDate}) · ${categoryLabel}: ${parsed.data.reason}. Awaiting your approval or rejection in Leave Management.`,
    });

    createNotification({
      recipientId: auth.userId,
      recipientRole: 'faculty',
      department: auth.department,
      category: 'Leave Request',
      title: `${categoryLabel} ${leaveId} pending admin approval`,
      message: `Your ${categoryLabel} request for ${parsed.data.leaveDate} requires administrator permission and has been sent for review.`,
    });

    res.status(201).json({
      leaveId,
      leaveCategory,
      categoryLabel,
      status: 'pending',
      approvalSource: 'manual',
      requiresAdminApproval: true,
      substitutionId: null,
      assignedSubstitute: null,
      recommendations: candidates.slice(0, 4),
      aiNote,
    });
    return;
  }

  const aiNote = affectedSlot
    ? autoSub
      ? `Auto-approved by SmartSched AI (${categoryLabel}). Timetable updated to ${autoSub.faculty_name} (${autoSub.compatibilityScore}% match · ${autoSub.aiReason}).`
      : leaveCategory === 'emergency'
        ? `Auto-approved by SmartSched AI (${categoryLabel}). Urgent administrator coverage needed for ${affectedSlot.course_code}.`
        : `Auto-approved by SmartSched AI (${categoryLabel}). No free substitute found for ${affectedSlot.course_code}; administrator review requested.`
    : `Auto-approved by SmartSched AI (${categoryLabel} · no class slot directly impacted).`;

  db.prepare(`
    INSERT INTO leave_requests (
      leave_id, faculty_id, faculty_name, department, leave_date, leave_category, reason, affected_slot_id,
      status, reviewed_by_admin_id, approval_source, ai_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'SMARTSCHED-AI', 'ai_default', ?, ?, ?)
  `).run(
    leaveId,
    auth.userId,
    auth.userName,
    auth.department || 'General',
    parsed.data.leaveDate,
    leaveCategory,
    parsed.data.reason,
    affectedSlot?.slot_id ?? null,
    aiNote,
    now,
    now,
  );

  let assignedSubId: string | null = null;
  if (affectedSlot && autoSub) {
    assignedSubId = makeId('SUB');
    const timeWindow = `${affectedSlot.start_time}–${affectedSlot.end_time}`;
    db.prepare(`
      INSERT INTO substitutions (
        sub_id, leave_id, slot_id, original_faculty_id, substitute_faculty_id,
        sub_date, department, batch_id, course_code, course_name, time_window, room,
        status, assigned_by_admin_id, compatibility_score, subject_match_score, workload_score, ai_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', 'SMARTSCHED-AI', ?, ?, ?, ?, ?)
    `).run(
      assignedSubId,
      leaveId,
      affectedSlot.slot_id,
      auth.userId,
      autoSub.faculty_id,
      parsed.data.leaveDate,
      affectedSlot.department,
      affectedSlot.batch_id,
      affectedSlot.course_code,
      affectedSlot.course_name,
      timeWindow,
      affectedSlot.room,
      autoSub.compatibilityScore,
      autoSub.subjectScore,
      autoSub.workloadScore,
      autoSub.aiReason,
      now,
    );

    // Directly modify the timetable to show the best AI-selected substitute instructor while retaining original_faculty_id
    db.prepare(
      `UPDATE timetables
       SET original_faculty_id = COALESCE(original_faculty_id, faculty_id),
           faculty_id = ?,
           status = 'substituted'
       WHERE slot_id = ?`,
    ).run(autoSub.faculty_id, affectedSlot.slot_id);

    createNotification({
      recipientId: autoSub.faculty_id,
      recipientRole: 'faculty',
      department: affectedSlot.department,
      category: 'Substitution',
      title: `Substitute assigned (${categoryLabel}) for ${affectedSlot.course_code}`,
      message: `Covering ${auth.userName} on ${parsed.data.leaveDate} (${timeWindow}) in ${affectedSlot.room}. Match: ${autoSub.compatibilityScore}% (${autoSub.aiReason}).`,
    });

    createNotification({
      recipientRole: 'student',
      department: affectedSlot.department,
      category: 'Substitution',
      title: `Timetable updated: ${affectedSlot.course_code}`,
      message: `${autoSub.faculty_name} will cover ${affectedSlot.course_name} on ${parsed.data.leaveDate} (${timeWindow}).`,
    });
  }

  // Always notify the Admin immediately when AI approves a Sick or Emergency leave by default
  createNotification({
    recipientRole: 'admin',
    category: 'AI Auto-Approved Leave',
    title: `${categoryLabel} auto-approved by AI for ${auth.userName}`,
    message: `${leaveId} (${parsed.data.leaveDate}) · ${categoryLabel}: ${parsed.data.reason}. ${aiNote}`,
  });

  createNotification({
    recipientId: auth.userId,
    recipientRole: 'faculty',
    department: auth.department,
    category: 'AI Auto-Approved Leave',
    title: `${categoryLabel} ${leaveId} approved automatically`,
    message: `${aiNote} The administrator has been notified.`,
  });

  res.status(201).json({
    leaveId,
    leaveCategory,
    categoryLabel,
    status: 'approved',
    approvalSource: 'ai_default',
    requiresAdminApproval: false,
    substitutionId: assignedSubId,
    assignedSubstitute: autoSub,
    recommendations: candidates.slice(0, 4),
    aiNote,
  });
});

schedulingRouter.patch('/leaves/:id', requireRole('admin'), (req, res) => {
  const parsed = reviewLeaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid decision (approved or rejected).' });
    return;
  }

  const leave = db
    .prepare('SELECT * FROM leave_requests WHERE leave_id = ?')
    .get(req.params.id) as
    | {
        leave_id: string;
        faculty_id: string;
        faculty_name: string;
        department: string;
        leave_date: string;
        affected_slot_id: string | null;
        status: string;
      }
    | undefined;
  if (!leave) {
    res.status(404).json({ error: 'Leave request not found.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE leave_requests SET status = ?, reviewed_by_admin_id = ?, approval_source = 'manual', updated_at = ? WHERE leave_id = ?",
  ).run(parsed.data.status, req.auth!.userId, now, leave.leave_id);

  let subId: string | null = null;
  if (parsed.data.status === 'approved' && parsed.data.substituteFacultyId && leave.affected_slot_id) {
    const slot = db
      .prepare('SELECT * FROM timetables WHERE slot_id = ?')
      .get(leave.affected_slot_id) as
      | {
          slot_id: string;
          department: string;
          batch_id: string;
          course_code: string;
          course_name: string;
          start_time: string;
          end_time: string;
          room: string;
        }
      | undefined;
    const subFaculty = db
      .prepare('SELECT faculty_id, faculty_name FROM faculty WHERE faculty_id = ? AND account_status = ?')
      .get(parsed.data.substituteFacultyId, 'active') as
      | { faculty_id: string; faculty_name: string }
      | undefined;

    if (slot && subFaculty && subFaculty.faculty_id !== leave.faculty_id) {
      const fullSlot = db.prepare('SELECT * FROM timetables WHERE slot_id = ?').get(leave.affected_slot_id) as {
        day_of_week: string;
        lab_requirement: string | null;
      };
      const ranked = rankSubstituteFaculty({
        originalFacultyId: leave.faculty_id,
        department: slot.department,
        courseName: slot.course_name,
        courseCode: slot.course_code,
        labRequirement: fullSlot.lab_requirement,
        dayOfWeek: fullSlot.day_of_week,
        startTime: slot.start_time,
        endTime: slot.end_time,
        excludeSlotId: slot.slot_id,
      });
      const match = ranked.find((c) => c.faculty_id === subFaculty.faculty_id);

      subId = makeId('SUB');
      const timeWindow = `${slot.start_time}–${slot.end_time}`;
      db.prepare(`
        INSERT INTO substitutions (
          sub_id, leave_id, slot_id, original_faculty_id, substitute_faculty_id,
          sub_date, department, batch_id, course_code, course_name, time_window, room,
          status, assigned_by_admin_id, compatibility_score, subject_match_score, workload_score, ai_reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', ?, ?, ?, ?, ?, ?)
      `).run(
        subId,
        leave.leave_id,
        slot.slot_id,
        leave.faculty_id,
        subFaculty.faculty_id,
        leave.leave_date,
        slot.department,
        slot.batch_id,
        slot.course_code,
        slot.course_name,
        timeWindow,
        slot.room,
        req.auth!.userId,
        match?.compatibilityScore ?? null,
        match?.subjectScore ?? null,
        match?.workloadScore ?? null,
        match?.aiReason ?? null,
        now,
      );
      db.prepare(
        `UPDATE timetables
         SET original_faculty_id = COALESCE(original_faculty_id, faculty_id),
             faculty_id = ?,
             status = 'substituted'
         WHERE slot_id = ?`,
      ).run(subFaculty.faculty_id, slot.slot_id);

      createNotification({
        recipientId: subFaculty.faculty_id,
        recipientRole: 'faculty',
        department: slot.department,
        category: 'Substitution',
        title: `Assigned as substitute for ${slot.course_code}`,
        message: `Covering ${leave.faculty_name} on ${leave.leave_date} (${timeWindow}) in ${slot.room}.`,
      });
      createNotification({
        recipientRole: 'student',
        department: slot.department,
        category: 'Substitution',
        title: `Timetable updated: ${slot.course_code}`,
        message: `${subFaculty.faculty_name} will cover ${slot.course_name} on ${leave.leave_date} (${timeWindow}).`,
      });
    }
  }

  createNotification({
    recipientId: leave.faculty_id,
    recipientRole: 'faculty',
    department: leave.department,
    category: 'Leave Request',
    title: `Leave request ${parsed.data.status}`,
    message: `Your leave request ${leave.leave_id} for ${leave.leave_date} was ${parsed.data.status} by the administrator.`,
  });

  res.json({ ok: true, status: parsed.data.status, substitutionId: subId });
});

// SUBSTITUTIONS
schedulingRouter.get('/substitutions', requireRole('admin', 'faculty'), (req, res) => {
  const auth = req.auth!;

  if (auth.userRole === 'faculty') {
    const rows = db
      .prepare(
        `SELECT s.*, ofac.faculty_name as original_faculty_name, sfac.faculty_name as substitute_faculty_name
         FROM substitutions s
         JOIN faculty ofac ON ofac.faculty_id = s.original_faculty_id
         JOIN faculty sfac ON sfac.faculty_id = s.substitute_faculty_id
         WHERE s.original_faculty_id = ? OR s.substitute_faculty_id = ?
         ORDER BY s.sub_date DESC`,
      )
      .all(auth.userId, auth.userId);
    res.json({ substitutions: rows });
    return;
  }

  const rows = db
    .prepare(
      `SELECT s.*, ofac.faculty_name as original_faculty_name, sfac.faculty_name as substitute_faculty_name
       FROM substitutions s
       JOIN faculty ofac ON ofac.faculty_id = s.original_faculty_id
       JOIN faculty sfac ON sfac.faculty_id = s.substitute_faculty_id
       ORDER BY s.created_at DESC`,
    )
    .all();
  res.json({ substitutions: rows });
});

// AI substitute recommendations ranked by subject compatibility, workload balance & free slot
schedulingRouter.get('/substitutions/recommendations', requireRole('admin', 'faculty'), (req, res) => {
  const slotId = typeof req.query.slotId === 'string' ? req.query.slotId.trim() : '';
  if (!slotId) {
    res.status(400).json({ error: 'slotId query parameter is required.' });
    return;
  }

  const slot = db
    .prepare(
      `SELECT t.*, f.faculty_name, ofac.faculty_name as original_faculty_name
       FROM timetables t
       JOIN faculty f ON f.faculty_id = t.faculty_id
       LEFT JOIN faculty ofac ON ofac.faculty_id = t.original_faculty_id
       WHERE t.slot_id = ?`,
    )
    .get(slotId) as
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        course_code: string;
        course_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        room: string;
        faculty_id: string;
        faculty_name: string;
        original_faculty_id: string | null;
        original_faculty_name: string | null;
        lab_requirement: string | null;
      }
    | undefined;
  if (!slot) {
    res.status(404).json({ error: 'Timetable slot not found.' });
    return;
  }

  const candidates = rankSubstituteFaculty({
    originalFacultyId: slot.original_faculty_id || slot.faculty_id,
    department: slot.department,
    courseName: slot.course_name,
    courseCode: slot.course_code,
    labRequirement: slot.lab_requirement,
    dayOfWeek: slot.day_of_week,
    startTime: slot.start_time,
    endTime: slot.end_time,
    excludeSlotId: slot.slot_id,
  });

  res.json({
    slot,
    candidates,
    recommended: candidates.find((c) => c.isAvailable) ?? candidates[0] ?? null,
  });
});

// Apply or reassign a substitute teacher directly onto the timetable
schedulingRouter.post('/substitutions/apply', requireRole('admin'), (req, res) => {
  const schema = z.object({
    slotId: z.string().trim().min(2),
    substituteFacultyId: z.string().trim().min(2),
    subDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    leaveId: z.string().trim().optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid timetable slot and substitute teacher.' });
    return;
  }

  const slot = db
    .prepare(
      `SELECT t.*, f.faculty_name
       FROM timetables t
       JOIN faculty f ON f.faculty_id = t.faculty_id
       WHERE t.slot_id = ?`,
    )
    .get(parsed.data.slotId) as
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        course_code: string;
        course_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        room: string;
        faculty_id: string;
        faculty_name: string;
        original_faculty_id: string | null;
        lab_requirement: string | null;
      }
    | undefined;
  if (!slot) {
    res.status(404).json({ error: 'Timetable slot not found.' });
    return;
  }

  const subFaculty = db
    .prepare('SELECT faculty_id, faculty_name FROM faculty WHERE faculty_id = ? AND account_status = ?')
    .get(parsed.data.substituteFacultyId, 'active') as
    | { faculty_id: string; faculty_name: string }
    | undefined;
  if (!subFaculty) {
    res.status(404).json({ error: 'Selected substitute faculty member not found or inactive.' });
    return;
  }

  const baseOriginalId = slot.original_faculty_id || slot.faculty_id;
  if (subFaculty.faculty_id === slot.faculty_id) {
    res.status(400).json({ error: `${subFaculty.faculty_name} is already assigned to this class.` });
    return;
  }

  const ranked = rankSubstituteFaculty({
    originalFacultyId: baseOriginalId,
    department: slot.department,
    courseName: slot.course_name,
    courseCode: slot.course_code,
    labRequirement: slot.lab_requirement,
    dayOfWeek: slot.day_of_week,
    startTime: slot.start_time,
    endTime: slot.end_time,
    excludeSlotId: slot.slot_id,
  });
  const match = ranked.find((c) => c.faculty_id === subFaculty.faculty_id);

  const subDate = parsed.data.subDate || new Date().toISOString().slice(0, 10);
  const subId = makeId('SUB');
  const timeWindow = `${slot.start_time}–${slot.end_time}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO substitutions (
      sub_id, leave_id, slot_id, original_faculty_id, substitute_faculty_id,
      sub_date, department, batch_id, course_code, course_name, time_window, room,
      status, assigned_by_admin_id, compatibility_score, subject_match_score, workload_score, ai_reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', ?, ?, ?, ?, ?, ?)
  `).run(
    subId,
    parsed.data.leaveId ?? null,
    slot.slot_id,
    baseOriginalId,
    subFaculty.faculty_id,
    subDate,
    slot.department,
    slot.batch_id,
    slot.course_code,
    slot.course_name,
    timeWindow,
    slot.room,
    req.auth!.userId,
    match?.compatibilityScore ?? null,
    match?.subjectScore ?? null,
    match?.workloadScore ?? null,
    match?.aiReason ?? 'Assigned by administrator',
    now,
  );

  // Immediately update timetable row to display the substitute instructor
  db.prepare(
    `UPDATE timetables
     SET original_faculty_id = COALESCE(original_faculty_id, faculty_id),
         faculty_id = ?,
         status = 'substituted'
     WHERE slot_id = ?`,
  ).run(subFaculty.faculty_id, slot.slot_id);

  if (parsed.data.leaveId) {
    db.prepare('UPDATE leave_requests SET ai_note = ?, updated_at = ? WHERE leave_id = ?').run(
      `Timetable updated to ${subFaculty.faculty_name} (${match ? `${match.compatibilityScore}% match · ${match.aiReason}` : 'Administrator override'}).`,
      now,
      parsed.data.leaveId,
    );
  }

  createNotification({
    recipientId: subFaculty.faculty_id,
    recipientRole: 'faculty',
    department: slot.department,
    category: 'Substitution',
    title: `Timetable updated: assigned ${slot.course_code}`,
    message: `You are now assigned to ${slot.course_name} on ${slot.day_of_week} (${timeWindow}) in ${slot.room}.`,
  });

  createNotification({
    recipientRole: 'student',
    department: slot.department,
    category: 'Substitution',
    title: `Teacher updated for ${slot.course_code}`,
    message: `${subFaculty.faculty_name} will teach ${slot.course_name} (${slot.day_of_week} ${timeWindow}).`,
  });

  res.status(201).json({
    ok: true,
    subId,
    substituteName: subFaculty.faculty_name,
    match: match ?? null,
  });
});

schedulingRouter.post('/substitutions', requireRole('admin'), (req, res) => {
  const parsed = createSubstitutionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide valid substitution details.' });
    return;
  }

  const slot = db
    .prepare('SELECT * FROM timetables WHERE slot_id = ?')
    .get(parsed.data.slotId) as
    | {
        slot_id: string;
        department: string;
        batch_id: string;
        course_code: string;
        course_name: string;
        day_of_week: string;
        start_time: string;
        end_time: string;
        room: string;
        faculty_id: string;
        original_faculty_id: string | null;
        lab_requirement: string | null;
      }
    | undefined;
  if (!slot) {
    res.status(404).json({ error: 'Timetable slot not found.' });
    return;
  }

  if (slot.faculty_id === parsed.data.substituteFacultyId) {
    res.status(400).json({ error: 'Choose a different faculty member as the substitute.' });
    return;
  }

  const subFaculty = db
    .prepare('SELECT faculty_id, faculty_name FROM faculty WHERE faculty_id = ? AND account_status = ?')
    .get(parsed.data.substituteFacultyId, 'active') as
    | { faculty_id: string; faculty_name: string }
    | undefined;
  if (!subFaculty) {
    res.status(404).json({ error: 'Substitute faculty member not found or inactive.' });
    return;
  }

  const baseOriginalId = slot.original_faculty_id || slot.faculty_id;
  const ranked = rankSubstituteFaculty({
    originalFacultyId: baseOriginalId,
    department: slot.department,
    courseName: slot.course_name,
    courseCode: slot.course_code,
    labRequirement: slot.lab_requirement,
    dayOfWeek: slot.day_of_week,
    startTime: slot.start_time,
    endTime: slot.end_time,
    excludeSlotId: slot.slot_id,
  });
  const match = ranked.find((c) => c.faculty_id === subFaculty.faculty_id);

  const subId = makeId('SUB');
  const timeWindow = `${slot.start_time}–${slot.end_time}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO substitutions (
      sub_id, leave_id, slot_id, original_faculty_id, substitute_faculty_id,
      sub_date, department, batch_id, course_code, course_name, time_window, room,
      status, assigned_by_admin_id, compatibility_score, subject_match_score, workload_score, ai_reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'assigned', ?, ?, ?, ?, ?, ?)
  `).run(
    subId,
    parsed.data.leaveId ?? null,
    slot.slot_id,
    baseOriginalId,
    subFaculty.faculty_id,
    parsed.data.subDate,
    slot.department,
    slot.batch_id,
    slot.course_code,
    slot.course_name,
    timeWindow,
    slot.room,
    req.auth!.userId,
    match?.compatibilityScore ?? null,
    match?.subjectScore ?? null,
    match?.workloadScore ?? null,
    match?.aiReason ?? null,
    now,
  );
  db.prepare(
    `UPDATE timetables
     SET original_faculty_id = COALESCE(original_faculty_id, faculty_id),
         faculty_id = ?,
         status = 'substituted'
     WHERE slot_id = ?`,
  ).run(subFaculty.faculty_id, slot.slot_id);

  createNotification({
    recipientId: subFaculty.faculty_id,
    recipientRole: 'faculty',
    department: slot.department,
    category: 'Substitution',
    title: `Substitute class assigned: ${slot.course_code}`,
    message: `Assigned to cover ${slot.course_name} on ${parsed.data.subDate} (${timeWindow}) in ${slot.room}.`,
  });

  createNotification({
    recipientRole: 'student',
    department: slot.department,
    category: 'Substitution',
    title: `Instructor change for ${slot.course_code}`,
    message: `${subFaculty.faculty_name} will teach ${slot.course_name} on ${parsed.data.subDate} (${timeWindow}).`,
  });

  res.status(201).json({ subId });
});

// NOTIFICATIONS
schedulingRouter.get('/notifications', (req, res) => {
  const auth = req.auth!;
  const rows = db
    .prepare(
      `SELECT notification_id, recipient_id, recipient_role, department, category, title, message, is_read, created_at
       FROM notifications
       WHERE recipient_id = ?
          OR (recipient_id IS NULL AND (recipient_role = 'all' OR (recipient_role = ? AND (department IS NULL OR department = ?))))
       ORDER BY created_at DESC LIMIT 80`,
    )
    .all(auth.userId, auth.userRole, auth.department);

  res.json({ notifications: rows });
});

schedulingRouter.patch('/notifications/:id/read', (req, res) => {
  const auth = req.auth!;
  const ntf = db
    .prepare(
      `SELECT notification_id FROM notifications
       WHERE notification_id = ?
         AND (recipient_id = ? OR (recipient_id IS NULL AND (recipient_role = 'all' OR (recipient_role = ? AND (department IS NULL OR department = ?)))))`,
    )
    .get(req.params.id, auth.userId, auth.userRole, auth.department) as { notification_id: string } | undefined;
  if (!ntf) {
    res.status(404).json({ error: 'Notification not found.' });
    return;
  }
  db.prepare('UPDATE notifications SET is_read = 1 WHERE notification_id = ?').run(req.params.id);
  res.json({ ok: true });
});

schedulingRouter.post('/notifications/read-all', (req, res) => {
  const auth = req.auth!;
  db.prepare(
    `UPDATE notifications SET is_read = 1
     WHERE recipient_id = ?
        OR (recipient_id IS NULL AND (recipient_role = 'all' OR (recipient_role = ? AND (department IS NULL OR department = ?))))`,
  ).run(auth.userId, auth.userRole, auth.department);
  res.json({ ok: true });
});
