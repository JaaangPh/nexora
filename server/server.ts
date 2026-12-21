import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config/config.js';
import { initFirebaseDatabase } from './database/firebase.js';
import { timingSafeEqual } from 'node:crypto';
import authRoutes from './routes/authRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import { settleDueVrsRewards } from './services/vrsService.js';
import { sendDueTelegramAnnouncement } from './services/telegramAnnouncement.js';

const app = express();

// Trust proxy for rate limiting behind reverse proxies/Capacitor
app.set('trust proxy', 1);

// CORS configuration supporting web and mobile Capacitor origins
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, Capacitor)
      if (!origin) return callback(null, true);
      if (
        config.corsOrigins.includes(origin) ||
        origin.startsWith('http://localhost') ||
        origin.startsWith('https://localhost') ||
        origin.startsWith('capacitor://') ||
        origin.startsWith('ionic://')
      ) {
        return callback(null, true);
      }
      return callback(null, true);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Initialize Firebase Cloud Firestore Database & Seed initial records
initFirebaseDatabase().catch((err) => {
  console.error('[Firebase Init Error]', err);
});

if (!process.env.VERCEL) {
  const settleRewards = () => {
    void settleDueVrsRewards().catch((error: unknown) => {
      console.error('[VRS Reward Scheduler Error]', error);
    });
  };
  const vrsRewardInterval = setInterval(settleRewards, 60_000);
  vrsRewardInterval.unref();
  settleRewards();

  const checkTelegramAnnouncement = () => {
    void sendDueTelegramAnnouncement().catch((error: unknown) => {
      console.error('[Telegram Announcement Scheduler Error]', error);
    });
  };
  const telegramAnnouncementInterval = setInterval(checkTelegramAnnouncement, 60_000);
  telegramAnnouncementInterval.unref();
  checkTelegramAnnouncement();
}

// Health Check (support both /api/health and /health)
app.get(['/api/health', '/health'], (req, res) => {
  res.json({
    status: 'online',
    system: 'Nexora Technologies Authentication Engine',
    database: 'Firebase Cloud Firestore',
    projectId: 'nexora-d0290',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// Auth Routes (support both /api/auth and /auth)
app.use(['/api/auth', '/auth'], authRoutes);
app.use('/api/payments/turbopay', paymentRoutes);
app.use('/api/admin', adminRoutes);

app.get('/api/cron/telegram-announcement', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret || cronSecret.length < 32) {
    res.status(503).json({ success: false, message: 'CRON_SECRET must be configured with at least 32 characters.' });
    return;
  }

  const authorization = req.header('authorization') || '';
  const expectedAuthorization = `Bearer ${cronSecret}`;
  const providedBuffer = Buffer.from(authorization);
  const expectedBuffer = Buffer.from(expectedAuthorization);
  if (
    providedBuffer.length !== expectedBuffer.length
    || !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    res.status(401).json({ success: false, message: 'Unauthorized scheduler request.' });
    return;
  }

  try {
    const sent = await sendDueTelegramAnnouncement();
    res.json({ success: true, sent });
  } catch (error) {
    console.error('[Telegram Announcement Cron Error]', error);
    res.status(500).json({ success: false, message: 'Could not send the scheduled Telegram announcement.' });
  }
});

// Redirect /admin frontend requests to dedicated admin portal
app.use((req, res, next) => {
  if (req.path === '/admin' || req.path.startsWith('/admin/')) {
    return res.redirect(302, 'https://www.stepm.fun/');
  }
  next();
});

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('[Unhandled Server Error]', err);
  res.status(500).json({
    success: false,
    message: err?.message || 'An unexpected internal system error occurred.',
    error: err?.name || 'Error',
  });
});

// Root API index
app.get('/api', (req, res) => {
  res.json({
    status: 'online',
    system: 'Nexora Technologies Authentication Engine',
    version: '1.0.0',
  });
});

// Start local HTTP server when running standalone (not on Vercel)
if (!process.env.VERCEL) {
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`====================================================`);
    console.log(`🚀 Nexora Technologies Server running on port ${config.port}`);
    console.log(`🔥 Database: Firebase Cloud Firestore (Project: nexora-d0290)`);
    console.log(`🔒 Authentication API available at http://localhost:${config.port}/api/auth`);
    console.log(`💡 Health check at http://localhost:${config.port}/api/health`);
    console.log(`====================================================`);
  });
}

export default app;
