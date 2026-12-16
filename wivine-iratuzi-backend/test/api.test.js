import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const mysqlHost = process.env.MYSQL_TEST_HOST;

test('MySQL schema creates the named database and includes sample records', async () => {
  const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
  assert.match(schema, /CREATE DATABASE IF NOT EXISTS `parkflow`/);
  assert.match(schema, /USE `parkflow`/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS parking_sessions/);
  assert.match(schema, /INSERT IGNORE INTO parking_sessions/);
});

test('ParkFlow MySQL API integration', { skip: !mysqlHost && 'Set MYSQL_TEST_HOST to run API integration tests.' }, async (t) => {
  process.env.JWT_SECRET = 'parkflow-test-secret-key-that-is-long-enough';
  process.env.DB_HOST = mysqlHost;
  process.env.DB_PORT = process.env.MYSQL_TEST_PORT || '3306';
  process.env.DB_USER = process.env.MYSQL_TEST_USER || 'root';
  process.env.DB_PASSWORD = process.env.MYSQL_TEST_PASSWORD || '';
  process.env.DB_NAME = process.env.MYSQL_TEST_DATABASE || 'parkflow_test';
  process.env.SEED_DEMO_DATA = 'true';
  process.env.FRONTEND_ORIGIN = 'http://localhost:5173';

  const [{ default: app }, { db, initializeDatabase }, { default: request }] = await Promise.all([
    import('../src/app.js'),
    import('../src/db.js'),
    import('supertest'),
  ]);
  await initializeDatabase();

  try {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'aline@parkflow.rw', password: 'parkflow123' });
    assert.equal(login.status, 200);
    const token = login.body.data.token;

    await t.test('rejects invalid credentials and protects private routes', async () => {
      const invalid = await request(app)
        .post('/api/auth/login')
        .send({ email: 'aline@parkflow.rw', password: 'wrong-password' });
      assert.equal(invalid.status, 401);

      const privateResponse = await request(app).get('/api/slots');
      assert.equal(privateResponse.status, 401);
    });

    await t.test('entry occupies its slot and prevents an active duplicate vehicle', async () => {
      const firstSlot = `T${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      const secondSlot = `T${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      for (const label of [firstSlot, secondSlot]) {
        await db.execute(
          `INSERT INTO parking_slots (id, facility_id, label, zone, status)
           VALUES (?, 'facility-kigali-city-tower', ?, 'Test Zone', 'available')`,
          [randomUUID(), label],
        );
      }

      const plate = `TEST ${randomUUID().slice(0, 7).toUpperCase()}`;
      const entry = await request(app)
        .post('/api/sessions')
        .set('Authorization', `Bearer ${token}`)
        .send({ plate, type: 'Car', slot: firstSlot });
      assert.equal(entry.status, 201);
      assert.match(entry.body.data.ticket, /^PF-[A-F0-9]{8}$/);

      const duplicate = await request(app)
        .post('/api/sessions')
        .set('Authorization', `Bearer ${token}`)
        .send({ plate, type: 'Car', slot: secondSlot });
      assert.equal(duplicate.status, 409);

      const checkout = await request(app)
        .post(`/api/sessions/${entry.body.data.id}/checkout`)
        .set('Authorization', `Bearer ${token}`)
        .send({ method: 'CASH' });
      assert.equal(checkout.status, 200);
    });

    await t.test('checkout records simulated payment and releases the slot', async () => {
      const slotLabel = `T${randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()}`;
      await db.execute(
        `INSERT INTO parking_slots (id, facility_id, label, zone, status)
         VALUES (?, 'facility-kigali-city-tower', ?, 'Test Zone', 'available')`,
        [randomUUID(), slotLabel],
      );
      const entry = await request(app)
        .post('/api/sessions')
        .set('Authorization', `Bearer ${token}`)
        .send({ plate: `TEST ${randomUUID().slice(0, 7).toUpperCase()}`, type: 'Motorbike', slot: slotLabel });
      assert.equal(entry.status, 201);

      const checkout = await request(app)
        .post(`/api/sessions/${entry.body.data.id}/checkout`)
        .set('Authorization', `Bearer ${token}`)
        .send({ method: 'MOBILE_MONEY' });
      assert.equal(checkout.status, 200);
      assert.equal(checkout.body.data.payment.status, 'SUCCESS');
      assert.equal(checkout.body.data.payment.amount, 500);

      const duplicate = await request(app)
        .post(`/api/sessions/${entry.body.data.id}/checkout`)
        .set('Authorization', `Bearer ${token}`)
        .send({ method: 'CASH' });
      assert.equal(duplicate.status, 409);

      const slots = await request(app).get('/api/slots').set('Authorization', `Bearer ${token}`);
      assert.equal(slots.body.data.find((item) => item.label === slotLabel).status, 'available');
      const audit = await request(app).get('/api/audit-logs').set('Authorization', `Bearer ${token}`);
      assert.ok(audit.body.data.some((item) => item.action === 'PAYMENT_PROCESSED'));
    });

    await t.test('enforces user role and facility boundaries', async () => {
      const forbidden = await request(app)
        .post('/api/auth/users')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: 'Owner Account',
          email: `owner-${randomUUID()}@example.com`,
          password: 'a-secure-test-password',
          role: 'Owner',
        });
      assert.equal(forbidden.status, 400);

      const crossFacility = await request(app)
        .get('/api/slots?facilityId=another-facility')
        .set('Authorization', `Bearer ${token}`);
      assert.equal(crossFacility.status, 403);

      const ownerLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'owner@parkflow.rw', password: 'parkflow123' });
      const created = await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${ownerLogin.body.data.token}`)
        .send({
          name: 'Test Cashier',
          email: `cashier-${randomUUID()}@example.com`,
          password: 'a-secure-test-password',
          role: 'Cashier',
          facilityId: 'facility-kigali-city-tower',
        });
      assert.equal(created.status, 201);

      const read = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${ownerLogin.body.data.token}`);
      assert.equal(read.status, 200);
      assert.ok(read.body.data.some((member) => member.id === created.body.data.id));

      const updated = await request(app)
        .patch(`/api/users/${created.body.data.id}`)
        .set('Authorization', `Bearer ${ownerLogin.body.data.token}`)
        .send({ name: 'Updated Cashier', role: 'Attendant' });
      assert.equal(updated.status, 200);
      assert.equal(updated.body.data.name, 'Updated Cashier');
      assert.equal(updated.body.data.role, 'Attendant');

      const staffLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: created.body.data.email, password: 'a-secure-test-password' });
      assert.equal(staffLogin.status, 200);

      const deleted = await request(app)
        .delete(`/api/users/${created.body.data.id}`)
        .set('Authorization', `Bearer ${ownerLogin.body.data.token}`);
      assert.equal(deleted.status, 200);
      const revoked = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${staffLogin.body.data.token}`);
      assert.equal(revoked.status, 401);

      const reactivated = await request(app)
        .patch(`/api/users/${created.body.data.id}`)
        .set('Authorization', `Bearer ${ownerLogin.body.data.token}`)
        .send({ active: true });
      assert.equal(reactivated.status, 200);
      assert.equal(reactivated.body.data.active, 1);
    });
  } finally {
    await db.close();
  }
});
