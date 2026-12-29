import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import 'dotenv/config';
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
import reportRoutes from './routes/reportRoutes';
import rateCardRoutes from './routes/rateCardRoutes';
import pincodeRoutes from './routes/pincodeRoutes';
import deliveryTypeRoutes from './routes/deliveryTypeRoutes';
import { roleRouter, teamRouter } from './routes/teamRoutes';
import deliveryPartnerRoutes from './routes/deliveryPartnerRoutes';
import {
  intlRateCardAdminRouter,
  intlOdaAdminRouter,
  intlQuotesRouter,
} from './routes/internationalRateCardRoutes';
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
app.use('/api/v1/admin/reports', reportRoutes);
app.use('/api/v1/admin/rate-cards', rateCardRoutes);
app.use('/api/v1/admin/international-rate-cards', intlRateCardAdminRouter);
app.use('/api/v1/admin/international-oda', intlOdaAdminRouter);
app.use('/api/v1/international', intlQuotesRouter);
app.use('/api/v1/pincodes', pincodeRoutes);
app.use('/api/v1/admin/delivery-types', deliveryTypeRoutes);
app.use('/api/v1/admin/delivery-partners', deliveryPartnerRoutes);
app.use('/api/v1/admin/roles', roleRouter);
app.use('/api/v1/admin/team', teamRouter);

app.get('/', (_req, res) => { res.json({ message: 'Ship-Rapid API is running' }); });
app.get('/api/v1/health', (_req, res) => { res.json({ status: 'ok' }); });

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    void initMailer();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err: Error) => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
