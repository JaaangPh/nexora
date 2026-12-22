import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  beginAdminTotpSetup,
  changeAdminPassword,
  createAdminAccount,
  getAdminAccounts,
  getAdminAnnouncement,
  getAdminTelegramAnnouncement,
  getAdminTelegramAnnouncementDestinations,
  sendAdminTelegramAnnouncementNow,
  getAdminActiveWorkouts,
  getAdminVrs,
  getAdminRunnerCooldowns,
  clearAdminRunnerCooldown,
  getAdminTransactions,
  getAdminRunnerPrices,
  getAdminRunnerRules,
  getAdminUserProfile,
  reviewWithdrawal,
  startAdminLogin,
  updateAdminRunnerPrice,
  updateAdminAnnouncement,
  updateAdminTelegramAnnouncement,
  updateAdminTelegramAnnouncementDestinations,
  updateAdminRunnerRule,
  grantAdminRunner,
  verifyAdminTotp,
  forceStopAdminUserWorkout,
  adminSessionMiddleware,
} from '../controllers/adminController.js';

const router = Router();
const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many administrator sign-in attempts. Please wait and try again.' },
});

router.post('/auth/login', adminAuthLimiter, startAdminLogin);
router.post('/auth/totp/setup', adminAuthLimiter, beginAdminTotpSetup);
router.post('/auth/totp/verify', adminAuthLimiter, verifyAdminTotp);
router.get('/transactions', adminSessionMiddleware, getAdminTransactions);
router.get('/runner-prices', adminSessionMiddleware, getAdminRunnerPrices);
router.put('/runner-prices', adminSessionMiddleware, updateAdminRunnerPrice);
router.get('/runner-rules', adminSessionMiddleware, getAdminRunnerRules);
router.put('/runner-rules', adminSessionMiddleware, updateAdminRunnerRule);
router.post('/runners/grant', adminSessionMiddleware, grantAdminRunner);
router.get('/active-workouts', adminSessionMiddleware, getAdminActiveWorkouts);
router.get('/vrs', adminSessionMiddleware, getAdminVrs);
router.get('/runner-cooldowns', adminSessionMiddleware, getAdminRunnerCooldowns);
router.delete('/runner-cooldowns', adminSessionMiddleware, clearAdminRunnerCooldown);
router.get('/announcement', adminSessionMiddleware, getAdminAnnouncement);
router.put('/announcement', adminSessionMiddleware, updateAdminAnnouncement);
router.post('/announcement', adminSessionMiddleware, updateAdminAnnouncement);
router.get('/telegram-announcement', adminSessionMiddleware, getAdminTelegramAnnouncement);
router.put('/telegram-announcement', adminSessionMiddleware, updateAdminTelegramAnnouncement);
router.get('/telegram-announcement/destinations', adminSessionMiddleware, getAdminTelegramAnnouncementDestinations);
router.put('/telegram-announcement/destinations', adminSessionMiddleware, updateAdminTelegramAnnouncementDestinations);
router.post('/telegram-announcement/send-now', adminSessionMiddleware, sendAdminTelegramAnnouncementNow);
router.get('/users/:userId', adminSessionMiddleware, getAdminUserProfile);
router.post('/users/:userId/force-stop-workout', adminSessionMiddleware, forceStopAdminUserWorkout);
router.put('/withdrawals/:orderId/review', adminSessionMiddleware, reviewWithdrawal);
router.put('/auth/password', adminAuthLimiter, adminSessionMiddleware, changeAdminPassword);
router.get('/accounts', adminSessionMiddleware, getAdminAccounts);
router.post('/accounts', adminAuthLimiter, adminSessionMiddleware, createAdminAccount);

export default router;
