process.env.NODE_ENV = 'test';

import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { resetDatabase } from '../src/db/reset.js';

export const app = createApp();
export { pool };

export async function resetAndSeed() {
  await resetDatabase({ seed: true });
}

export async function loginAs(username, password = 'DemoPass123!') {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  if (res.status !== 200) {
    throw new Error(`Login failed for ${username}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return {
    token: res.body.token,
    user: res.body.user,
    authHeader: { Authorization: `Bearer ${res.body.token}` },
  };
}

export async function acquireLock(token, patientId) {
  const res = await request(app)
    .post(`/api/patients/${patientId}/lock/acquire`)
    .set('Authorization', `Bearer ${token}`)
    .send({});
  if (res.status !== 200) {
    throw new Error(`Lock acquire failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.lock;
}

export async function patientIdByCode(code) {
  const { rows } = await pool.query('SELECT patient_id FROM patients WHERE patient_code = $1', [code]);
  return rows[0].patient_id;
}

export async function caseIdByCode(code) {
  const { rows } = await pool.query('SELECT case_id FROM cases WHERE case_code = $1', [code]);
  return rows[0].case_id;
}
