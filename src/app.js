import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import helmet from 'helmet';
import path from 'node:path';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { errorHandler } from './middleware/errorHandler.js';
import adminRoutes from './routes/admin.js';
import appointmentRoutes from './routes/appointments.js';
import authRoutes from './routes/auth.js';
import caseRoutes from './routes/cases.js';
import financeRoutes from './routes/finance.js';
import patientRoutes from './routes/patients.js';
import reportRoutes from './routes/reports.js';
import specialtyRoutes from './routes/specialties.js';

export function createApp() {
  const app = express();

  app.use(helmet({
    contentSecurityPolicy: false,
  }));
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', database: 'connected', env: config.env });
    } catch (err) {
      res.status(503).json({ status: 'error', database: 'disconnected', message: err.message });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/specialties', specialtyRoutes);
  app.use('/api/patients', patientRoutes);
  app.use('/api/cases', caseRoutes);
  app.use('/api/appointments', appointmentRoutes);
  app.use('/api/finance', financeRoutes);
  app.use('/api', reportRoutes);
  app.use('/api/admin', adminRoutes);

  // Serve built frontend if present
  const clientDistDir = path.join(config.rootDir, 'client', 'dist');
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found' } });
  });

  app.use(errorHandler);
  return app;
}
