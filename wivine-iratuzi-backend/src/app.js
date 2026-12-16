import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { db, toSqlDate, writeAudit } from './db.js';
import { allowRoles, asyncRoute, authenticate, canAccessFacility } from './middleware.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24) {
  throw new Error(
    'JWT_SECRET is missing or too short. Copy .env.example to .env in the backend folder, then set JWT_SECRET to at least 24 characters.',
  );
}

const app = express();
const roles = ['Owner', 'Manager', 'Attendant', 'Cashier'];
const facilityReadRoles = ['Owner', 'Manager', 'Attendant', 'Cashier'];
const operationsRoles = ['Owner', 'Manager', 'Attendant'];
const checkoutRoles = ['Owner', 'Manager', 'Attendant', 'Cashier'];

app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin: (process.env.FRONTEND_ORIGIN || 'http://localhost:5173').split(',').map((item) => item.trim()),
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }));

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function validString(value, label, max = 120) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > max) {
    fail(400, `${label} is required and must be at most ${max} characters.`);
  }
  return value.trim();
}

function sessionRow(row) {
  return {
    id: row.id,
    ticket: row.ticket,
    plate: row.plate,
    type: row.type,
    phone: row.phone,
    photo: row.photo_reference,
    slot: row.slot,
    facilityId: row.facility_id,
    entered: new Date(row.entered_at).getTime(),
    exited: row.exited_at ? new Date(row.exited_at).getTime() : null,
    status: row.status,
    fee: row.fee_cents == null ? null : Number(row.fee_cents) / 100,
  };
}

async function getFacilityId(user, requestedId) {
  const facilityId = requestedId || user.facility_id;
  if (facilityId) {
    if (!canAccessFacility(user, facilityId)) fail(403, 'Facility access denied.');
    return facilityId;
  }
  if (user.role !== 'Owner') fail(403, 'Facility access denied.');
  const firstFacility = await db.get('SELECT id FROM facilities ORDER BY name LIMIT 1');
  if (!firstFacility) fail(404, 'No parking facility is configured.');
  return firstFacility.id;
}

async function getSession(id, connection) {
  return db.get(
    `SELECT s.*, v.plate, v.type, v.phone, v.photo_reference, p.label AS slot
     FROM parking_sessions s
     JOIN vehicles v ON v.id = s.vehicle_id
     JOIN parking_slots p ON p.id = s.slot_id
     WHERE s.id = ?`,
    [id],
    connection,
  );
}

async function listSessions({ facilityId, status, search, from, to }) {
  const conditions = ['s.facility_id = ?'];
  const params = [facilityId];
  if (status) {
    conditions.push('s.status = ?');
    params.push(status);
  }
  if (from) {
    conditions.push('s.entered_at >= ?');
    params.push(from);
  }
  if (to) {
    conditions.push('s.entered_at <= ?');
    params.push(to);
  }
  if (search) {
    conditions.push('(v.plate LIKE ? OR s.ticket LIKE ? OR p.label LIKE ?)');
    const query = `%${search}%`;
    params.push(query, query, query);
  }
  const rows = await db.all(
    `SELECT s.*, v.plate, v.type, v.phone, v.photo_reference, p.label AS slot
     FROM parking_sessions s
     JOIN vehicles v ON v.id = s.vehicle_id
     JOIN parking_slots p ON p.id = s.slot_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.entered_at DESC`,
    params,
  );
  return rows.map(sessionRow);
}

app.get('/api/health', asyncRoute(async (req, res) => {
  await db.get('SELECT 1 AS ok');
  res.json({ success: true, data: { status: 'ok', timestamp: new Date().toISOString() } });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const email = validString(req.body?.email, 'Email', 254).toLowerCase();
  const password = validString(req.body?.password, 'Password', 200);
  const user = await db.get('SELECT * FROM users WHERE email = ? AND active = 1', [email]);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    fail(401, 'Invalid email or password.');
  }
  const token = jwt.sign(
    { sub: user.id, name: user.name, role: user.role, facility_id: user.facility_id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '8h' },
  );
  await writeAudit({
    facilityId: user.facility_id,
    userId: user.id,
    action: 'LOGIN',
    entityType: 'user',
    entityId: user.id,
  });
  res.json({
    success: true,
    data: {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, facilityId: user.facility_id },
    },
  });
}));

app.get('/api/auth/me', authenticate, asyncRoute(async (req, res) => {
  const user = await db.get(
    `SELECT id, name, email, role, facility_id AS facilityId
     FROM users WHERE id = ? AND active = 1`,
    [req.user.sub],
  );
  if (!user) fail(401, 'Account is inactive or no longer exists.');
  res.json({ success: true, data: user });
}));

async function createStaff(req, res) {
  const name = validString(req.body?.name, 'Name');
  const email = validString(req.body?.email, 'Email', 254).toLowerCase();
  const password = validString(req.body?.password, 'Password', 200);
  const role = req.body?.role;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'A valid email is required.');
  if (password.length < 10) fail(400, 'Password must be at least 10 characters.');
  if (!roles.includes(role) || (req.user.role !== 'Owner' && role === 'Owner')) {
    fail(400, 'This role cannot be assigned by your account.');
  }
  const facilityId = req.user.role === 'Owner'
    ? (req.body?.facilityId || null)
    : req.user.facility_id;
  if (facilityId && !await db.get('SELECT id FROM facilities WHERE id = ?', [facilityId])) {
    fail(400, 'The selected parking facility does not exist.');
  }
  const id = randomUUID();
  try {
    await db.execute(
      `INSERT INTO users (id, name, email, password_hash, role, facility_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, name, email, bcrypt.hashSync(password, 10), role, facilityId],
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'An account with this email already exists.');
    throw error;
  }
  await writeAudit({
    facilityId,
    userId: req.user.sub,
    action: 'USER_CREATED',
    entityType: 'user',
    entityId: id,
    details: { email, role },
  });
  res.status(201).json({ success: true, data: { id, name, email, role, facilityId } });
}

async function updateStaff(req, res) {
  const member = await db.get('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!member) fail(404, 'Staff account not found.');
  if (req.user.role !== 'Owner' && (
    member.facility_id !== req.user.facility_id || member.role === 'Owner'
  )) fail(403, 'You are not authorized to update this staff account.');

  const name = req.body?.name === undefined ? member.name : validString(req.body.name, 'Name');
  const email = req.body?.email === undefined
    ? member.email
    : validString(req.body.email, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'A valid email is required.');

  const role = req.body?.role === undefined ? member.role : req.body.role;
  if (!roles.includes(role) || (req.user.role !== 'Owner' && role === 'Owner')) {
    fail(400, 'This role cannot be assigned by your account.');
  }
  if (req.user.sub === member.id && role !== member.role) {
    fail(400, 'You cannot change your own role.');
  }

  let active = Boolean(member.active);
  if (req.body?.active !== undefined) {
    if (![true, false, 0, 1].includes(req.body.active)) fail(400, 'Active must be a boolean value.');
    active = req.body.active === true || req.body.active === 1;
  }
  if (req.user.sub === member.id && !active) fail(400, 'You cannot deactivate your own account.');

  const facilityId = req.user.role === 'Owner'
    ? (req.body?.facilityId === undefined ? member.facility_id : req.body.facilityId || null)
    : req.user.facility_id;
  if (facilityId && !await db.get('SELECT id FROM facilities WHERE id = ?', [facilityId])) {
    fail(400, 'The selected parking facility does not exist.');
  }

  const values = [name, email, role, facilityId, active ? 1 : 0];
  let sql = 'UPDATE users SET name = ?, email = ?, role = ?, facility_id = ?, active = ?';
  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (req.body.password.length < 10) fail(400, 'Password must be at least 10 characters.');
    sql += ', password_hash = ?';
    values.push(bcrypt.hashSync(req.body.password, 10));
  }
  sql += ' WHERE id = ?';
  values.push(member.id);
  try {
    await db.execute(sql, values);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'An account with this email already exists.');
    throw error;
  }
  await writeAudit({
    facilityId,
    userId: req.user.sub,
    action: 'USER_UPDATED',
    entityType: 'user',
    entityId: member.id,
    details: { email, role, active },
  });
  res.json({
    success: true,
    data: { id: member.id, name, email, role, facilityId, active: Number(active) },
  });
}

async function deactivateStaff(req, res) {
  const member = await db.get('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!member) fail(404, 'Staff account not found.');
  if (req.user.role !== 'Owner' && (
    member.facility_id !== req.user.facility_id || member.role === 'Owner'
  )) fail(403, 'You are not authorized to deactivate this staff account.');
  if (req.user.sub === member.id) fail(400, 'You cannot deactivate your own account.');
  if (!member.active) fail(409, 'This staff account is already inactive.');
  await db.execute('UPDATE users SET active = 0 WHERE id = ?', [member.id]);
  await writeAudit({
    facilityId: member.facility_id,
    userId: req.user.sub,
    action: 'USER_DEACTIVATED',
    entityType: 'user',
    entityId: member.id,
    details: { email: member.email },
  });
  res.json({ success: true, data: { id: member.id, active: 0 } });
}

app.post(['/api/users', '/api/auth/users'], authenticate, allowRoles('Owner', 'Manager'), asyncRoute(createStaff));

app.get('/api/users', authenticate, allowRoles('Owner', 'Manager'), asyncRoute(async (req, res) => {
  const users = await db.all(
    `SELECT id, name, email, role, facility_id AS facilityId, active, created_at AS createdAt
     FROM users WHERE (? = 'Owner' OR facility_id = ?) ORDER BY name`,
    [req.user.role, req.user.facility_id],
  );
  res.json({ success: true, data: users });
}));

app.route('/api/users/:id')
  .put(authenticate, allowRoles('Owner', 'Manager'), asyncRoute(updateStaff))
  .patch(authenticate, allowRoles('Owner', 'Manager'), asyncRoute(updateStaff))
  .delete(authenticate, allowRoles('Owner', 'Manager'), asyncRoute(deactivateStaff));

app.get('/api/facilities', authenticate, allowRoles(...facilityReadRoles), asyncRoute(async (req, res) => {
  const facilities = req.user.role === 'Owner'
    ? await db.all('SELECT id, name, address FROM facilities ORDER BY name')
    : await db.all('SELECT id, name, address FROM facilities WHERE id = ?', [req.user.facility_id]);
  res.json({ success: true, data: facilities });
}));

app.get('/api/slots', authenticate, allowRoles(...facilityReadRoles), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const slots = await db.all(
    `SELECT p.id, p.label, p.zone, p.status, p.facility_id AS facilityId,
            v.plate, s.ticket
     FROM parking_slots p
     LEFT JOIN parking_sessions s ON s.slot_id = p.id AND s.status = 'ACTIVE'
     LEFT JOIN vehicles v ON v.id = s.vehicle_id
     WHERE p.facility_id = ? ORDER BY p.label`,
    [facilityId],
  );
  res.json({ success: true, data: slots });
}));

app.get('/api/sessions', authenticate, allowRoles(...facilityReadRoles), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const status = req.query.status?.toUpperCase();
  if (status && !['ACTIVE', 'COMPLETED'].includes(status)) fail(400, 'Invalid session status.');
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
    fail(400, 'Report date filters must be valid dates.');
  }
  const sessions = await listSessions({
    facilityId,
    status,
    search: typeof req.query.search === 'string' ? req.query.search.trim() : null,
    from: from ? toSqlDate(from) : null,
    to: to ? toSqlDate(to) : null,
  });
  res.json({ success: true, data: sessions });
}));

app.post('/api/sessions', authenticate, allowRoles(...operationsRoles), asyncRoute(async (req, res) => {
  const plate = validString(req.body?.plate, 'Vehicle registration', 20).toUpperCase();
  const type = req.body?.type;
  const slot = validString(req.body?.slot, 'Parking slot', 30).toUpperCase();
  if (!/^[A-Z0-9 -]{2,20}$/.test(plate)) fail(400, 'Vehicle registration contains invalid characters.');
  if (!['Car', 'Motorbike', 'Truck'].includes(type)) fail(400, 'Vehicle type is invalid.');
  const phone = req.body?.phone ? validString(req.body.phone, 'Phone number', 30) : null;
  const photo = req.body?.photo ? validString(req.body.photo, 'Photo reference', 500) : null;
  const facilityId = await getFacilityId(req.user, req.body?.facilityId);
  const slotRow = await db.get(
    'SELECT * FROM parking_slots WHERE label = ? AND facility_id = ?',
    [slot, facilityId],
  );
  if (!slotRow) fail(404, 'Parking slot not found.');
  if (slotRow.status !== 'available') fail(409, 'That parking slot is not available.');
  if (await db.get(
    `SELECT 1 FROM parking_sessions s JOIN vehicles v ON v.id = s.vehicle_id
     WHERE v.plate = ? AND s.status = 'ACTIVE' AND s.facility_id = ?`,
    [plate, facilityId],
  )) fail(409, 'This vehicle already has an active session.');

  const id = randomUUID();
  const vehicleId = randomUUID();
  const ticket = `PF-${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
  const enteredAt = toSqlDate(new Date());
  try {
    await db.transaction(async (connection) => {
      await db.execute(
        `INSERT INTO vehicles (id, plate, type, phone, photo_reference)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           type = VALUES(type), phone = VALUES(phone), photo_reference = VALUES(photo_reference)`,
        [vehicleId, plate, type, phone, photo],
        connection,
      );
      const savedVehicle = await db.get('SELECT id FROM vehicles WHERE plate = ?', [plate], connection);
      await db.execute(
        `INSERT INTO parking_sessions
         (id, ticket, vehicle_id, slot_id, facility_id, entered_at, status, entry_user_id)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
        [id, ticket, savedVehicle.id, slotRow.id, facilityId, enteredAt, req.user.sub],
        connection,
      );
      const slotUpdate = await db.execute(
        `UPDATE parking_slots SET status = 'occupied'
         WHERE id = ? AND status = 'available'`,
        [slotRow.id],
        connection,
      );
      if (slotUpdate.affectedRows !== 1) fail(409, 'That parking slot is no longer available.');
      await writeAudit({
        facilityId,
        userId: req.user.sub,
        action: 'VEHICLE_ENTRY',
        entityType: 'parking_session',
        entityId: id,
        details: { plate, slot, ticket },
      }, connection);
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'Vehicle or parking slot already has an active session.');
    throw error;
  }
  res.status(201).json({ success: true, data: sessionRow(await getSession(id)) });
}));

app.post('/api/sessions/:id/checkout', authenticate, allowRoles(...checkoutRoles), asyncRoute(async (req, res) => {
  const method = req.body?.method;
  if (!['CASH', 'MOBILE_MONEY'].includes(method)) fail(400, 'Payment method must be CASH or MOBILE_MONEY.');
  const session = await getSession(req.params.id);
  if (!session) fail(404, 'Parking session not found.');
  if (!canAccessFacility(req.user, session.facility_id)) fail(403, 'Facility access denied.');
  if (session.status !== 'ACTIVE') fail(409, 'This parking session is already complete.');

  const rule = await db.get(
    'SELECT hourly_rate_cents, minimum_fee_cents FROM pricing_rules WHERE facility_id = ? AND active = 1',
    [session.facility_id],
  );
  if (!rule) fail(500, 'No active pricing rule is configured for this facility.');
  const exitedAt = new Date();
  const durationHours = Math.max(1, Math.ceil((exitedAt.getTime() - new Date(session.entered_at).getTime()) / 3_600_000));
  const amountCents = Math.max(Number(rule.minimum_fee_cents), durationHours * Number(rule.hourly_rate_cents));
  const paymentId = randomUUID();
  const reference = `SIM-${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`;
  try {
    await db.transaction(async (connection) => {
      const updated = await db.execute(
        `UPDATE parking_sessions
         SET status = 'COMPLETED', exited_at = ?, exit_user_id = ?, fee_cents = ?
         WHERE id = ? AND status = 'ACTIVE'`,
        [toSqlDate(exitedAt), req.user.sub, amountCents, session.id],
        connection,
      );
      if (updated.affectedRows !== 1) fail(409, 'This parking session is already complete.');
      await db.execute(
        `INSERT INTO payments
         (id, session_id, amount_cents, method, reference, status, responsible_user_id)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?)`,
        [paymentId, session.id, amountCents, method, reference, req.user.sub],
        connection,
      );
      await db.execute(
        "UPDATE parking_slots SET status = 'available' WHERE id = ?",
        [session.slot_id],
        connection,
      );
      await writeAudit({
        facilityId: session.facility_id,
        userId: req.user.sub,
        action: 'VEHICLE_CHECKOUT',
        entityType: 'parking_session',
        entityId: session.id,
        details: { ticket: session.ticket, amountCents, method, paymentReference: reference },
      }, connection);
      await writeAudit({
        facilityId: session.facility_id,
        userId: req.user.sub,
        action: 'PAYMENT_PROCESSED',
        entityType: 'payment',
        entityId: paymentId,
        details: { ticket: session.ticket, amountCents, method, reference, status: 'SUCCESS' },
      }, connection);
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') fail(409, 'A successful payment already exists for this session.');
    throw error;
  }
  res.json({
    success: true,
    data: {
      session: sessionRow(await getSession(session.id)),
      payment: {
        id: paymentId,
        amount: amountCents / 100,
        method,
        reference,
        status: 'SUCCESS',
        receipt: `ParkFlow receipt ${reference}`,
      },
    },
  });
}));

app.get('/api/payments', authenticate, allowRoles('Owner', 'Manager', 'Cashier'), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const payments = await db.all(
    `SELECT p.id, p.session_id AS sessionId, p.amount_cents / 100.0 AS amount,
            p.method, p.reference, p.status, p.created_at AS createdAt,
            v.plate, s.ticket, u.name AS responsibleUser
     FROM payments p
     JOIN parking_sessions s ON s.id = p.session_id
     JOIN vehicles v ON v.id = s.vehicle_id
     JOIN users u ON u.id = p.responsible_user_id
     WHERE s.facility_id = ? ORDER BY p.created_at DESC`,
    [facilityId],
  );
  res.json({ success: true, data: payments.map((payment) => ({ ...payment, amount: Number(payment.amount) })) });
}));

app.get('/api/dashboard', authenticate, allowRoles(...facilityReadRoles), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const counts = await db.get(
    `SELECT COUNT(*) AS total,
       COALESCE(SUM(status = 'available'), 0) AS available,
       COALESCE(SUM(status = 'occupied'), 0) AS occupied
     FROM parking_slots WHERE facility_id = ?`,
    [facilityId],
  );
  const sessions = await db.get(
    `SELECT
       COALESCE(SUM(status = 'ACTIVE'), 0) AS activeSessions,
       COALESCE(SUM(status = 'COMPLETED' AND DATE(exited_at) = UTC_DATE()), 0) AS completedToday,
       COALESCE(SUM(DATE(entered_at) = UTC_DATE()), 0) AS vehiclesEnteredToday
     FROM parking_sessions WHERE facility_id = ?`,
    [facilityId],
  );
  const revenue = await db.get(
    `SELECT COALESCE(SUM(p.amount_cents), 0) / 100.0 AS revenueToday
     FROM payments p JOIN parking_sessions s ON s.id = p.session_id
     WHERE s.facility_id = ? AND p.status = 'SUCCESS' AND DATE(p.created_at) = UTC_DATE()`,
    [facilityId],
  );
  res.json({ success: true, data: { ...counts, ...sessions, ...revenue } });
}));

app.get('/api/reports', authenticate, allowRoles('Owner', 'Manager', 'Cashier'), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const from = req.query.from ? new Date(req.query.from) : new Date(0);
  const to = req.query.to ? new Date(req.query.to) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    fail(400, 'A valid date range is required.');
  }
  const fromSql = toSqlDate(from);
  const toSql = toSqlDate(to);
  const sessions = await listSessions({ facilityId, from: fromSql, to: toSql });
  const payments = await db.get(
    `SELECT COALESCE(SUM(amount_cents), 0) / 100.0 AS revenue,
            COUNT(*) AS successfulPayments
     FROM payments p JOIN parking_sessions s ON s.id = p.session_id
     WHERE s.facility_id = ? AND p.status = 'SUCCESS' AND p.created_at BETWEEN ? AND ?`,
    [facilityId, fromSql, toSql],
  );
  res.json({ success: true, data: { sessions, ...payments, revenue: Number(payments.revenue) } });
}));

app.get('/api/audit-logs', authenticate, allowRoles('Owner', 'Manager'), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 200);
  const logs = await db.all(
    `SELECT a.id, a.action, a.entity_type AS entityType, a.entity_id AS entityId,
            a.details, a.created_at AS createdAt, u.name AS userName
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.facility_id = ? ORDER BY a.created_at DESC LIMIT ?`,
    [facilityId, limit],
  );
  res.json({
    success: true,
    data: logs.map((row) => ({
      ...row,
      details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details,
    })),
  });
}));

app.get('/api/reservations', authenticate, allowRoles('Owner', 'Manager', 'Attendant'), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const rows = await db.all(
    `SELECT r.id, r.plate, r.reserved_for AS date, p.label AS slot, r.status
     FROM reservations r JOIN parking_slots p ON p.id = r.slot_id
     WHERE r.facility_id = ? AND r.status = 'BOOKED' ORDER BY r.reserved_for`,
    [facilityId],
  );
  res.json({ success: true, data: rows });
}));

app.post('/api/reservations', authenticate, allowRoles('Owner', 'Manager', 'Attendant'), asyncRoute(async (req, res) => {
  const plate = validString(req.body?.plate, 'Vehicle registration', 20).toUpperCase();
  const slot = validString(req.body?.slot, 'Parking slot', 30).toUpperCase();
  const date = new Date(req.body?.date);
  if (Number.isNaN(date.getTime())) fail(400, 'Reservation date must be valid.');
  const facilityId = await getFacilityId(req.user, req.body?.facilityId);
  const slotRow = await db.get(
    'SELECT id, status FROM parking_slots WHERE facility_id = ? AND label = ?',
    [facilityId, slot],
  );
  if (!slotRow) fail(404, 'Parking slot not found.');
  if (slotRow.status !== 'available') fail(409, 'That parking slot is not available.');
  const id = randomUUID();
  await db.execute(
    `INSERT INTO reservations (id, facility_id, slot_id, plate, reserved_for, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, facilityId, slotRow.id, plate, toSqlDate(date), req.user.sub],
  );
  await writeAudit({
    facilityId,
    userId: req.user.sub,
    action: 'RESERVATION_CREATED',
    entityType: 'reservation',
    entityId: id,
    details: { plate, slot },
  });
  res.status(201).json({ success: true, data: { id, plate, slot, date: date.toISOString(), status: 'BOOKED' } });
}));

app.delete('/api/reservations/:id', authenticate, allowRoles('Owner', 'Manager', 'Attendant'), asyncRoute(async (req, res) => {
  const facilityId = await getFacilityId(req.user, req.query.facilityId);
  const reservation = await db.get(
    'SELECT * FROM reservations WHERE id = ? AND facility_id = ? AND status = ?',
    [req.params.id, facilityId, 'BOOKED'],
  );
  if (!reservation) fail(404, 'Active reservation not found.');
  await db.execute("UPDATE reservations SET status = 'CANCELLED' WHERE id = ?", [reservation.id]);
  await writeAudit({
    facilityId,
    userId: req.user.sub,
    action: 'RESERVATION_CANCELLED',
    entityType: 'reservation',
    entityId: reservation.id,
  });
  res.json({ success: true, data: { id: reservation.id, status: 'CANCELLED' } });
}));

app.use('/api', (req, res) => {
  res.status(404).json({ success: false, error: 'API endpoint not found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, error: 'Request body must contain valid JSON.' });
  }
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({
    success: false,
    error: status >= 500 ? 'An unexpected server error occurred.' : error.message,
  });
});

export default app;
