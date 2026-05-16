import 'dotenv/config';
import { setDefaultResultOrder } from 'dns';
setDefaultResultOrder('ipv4first'); // prevent ENETUNREACH on IPv6-only hosts
import mongoose from 'mongoose';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';

import authRoutes from './routes/authRoutes';
import userRoutes from './routes/userRoutes';
import kycRoutes from './routes/kycRoutes';
import clientRoutes from './routes/clientRoutes';
import auditLogRoutes from './routes/auditLogRoutes';
import { orderRouter, adminOrderRouter } from './routes/orderRoutes';
import loggerMiddleware from './middlewares/loggerMiddleware';
import { initMailer } from './lib/mailer';

const app = express();
const PORT = process.env.PORT ?? 4000;

const corsOrigins = process.env.CORS_ORIGINS?.split(',') ?? ['http://localhost:3000'];
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use(loggerMiddleware);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/kyc', kycRoutes);
app.use('/api/v1/admin/clients', clientRoutes);
app.use('/api/v1/admin/audit-logs', auditLogRoutes);
app.use('/api/v1/orders', orderRouter);
app.use('/api/v1/admin/orders', adminOrderRouter);

app.get('/', (_req, res) => { res.json({ message: 'Ship-Rapid API is running' }); });
app.get('/api/v1/health', (_req, res) => { res.json({ status: 'ok' }); });

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    initMailer();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err: Error) => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
