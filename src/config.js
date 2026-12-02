import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const isTest = process.env.NODE_ENV === 'test';

export const config = {
  env: process.env.NODE_ENV || 'development',
  isTest,
  port: Number(process.env.PORT || 3000),
  databaseUrl: isTest
    ? (process.env.TEST_DATABASE_URL || 'postgresql://mcms_user:mcms_password@localhost:5432/mcms_test')
    : (process.env.DATABASE_URL || 'postgresql://mcms_user:mcms_password@localhost:5432/mcms'),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-in-production-mcms-secret-2026',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  uploadDir: path.resolve(rootDir, process.env.UPLOAD_DIR || 'storage/attachments'),
  defaultLockLeaseMinutes: Number(process.env.DEFAULT_LOCK_LEASE_MINUTES || 15),
  rootDir,
};
