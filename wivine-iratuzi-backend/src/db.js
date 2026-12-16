import 'dotenv/config';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const databaseName = process.env.DB_NAME || 'parkflow';
if (!/^[a-zA-Z0-9_]+$/.test(databaseName)) {
  throw new Error('DB_NAME may contain only letters, numbers and underscores.');
}

const connectionOptions = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  ...(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'
    ? { allowPublicKeyRetrieval: true }
    : {}),
  timezone: 'Z',
  dateStrings: false,
};

const pool = mysql.createPool({
  ...connectionOptions,
  database: databaseName,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  queueLimit: 0,
});

export async function initializeDatabase() {
  const connection = await mysql.createConnection({
    ...connectionOptions,
    multipleStatements: true,
  });
  try {
    const schema = await readFile(resolve(here, '../db/schema.sql'), 'utf8');
    const configuredSchema = schema.replaceAll('`parkflow`', `\`${databaseName}\``);
    const sql = process.env.SEED_DEMO_DATA === 'false'
      ? configuredSchema.split('-- DEMO SEED DATA')[0]
      : configuredSchema;
    await connection.query(sql);
  } finally {
    await connection.end();
  }
}

export const db = {
  async get(sql, params = [], connection = pool) {
    const [rows] = await connection.execute(sql, params);
    return rows[0];
  },
  async all(sql, params = [], connection = pool) {
    const [rows] = await connection.execute(sql, params);
    return rows;
  },
  async execute(sql, params = [], connection = pool) {
    const [result] = await connection.execute(sql, params);
    return result;
  },
  async transaction(work) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  },
  close() {
    return pool.end();
  },
};

export function toSqlDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError('Invalid date value.');
  return date.toISOString().slice(0, 23).replace('T', ' ');
}

export async function writeAudit(
  { facilityId, userId, action, entityType, entityId, details = {} },
  connection,
) {
  await db.execute(
    `INSERT INTO audit_logs
      (id, facility_id, user_id, action, entity_type, entity_id, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      facilityId || null,
      userId || null,
      action,
      entityType,
      entityId || null,
      JSON.stringify(details),
      toSqlDate(new Date()),
    ],
    connection,
  );
}
