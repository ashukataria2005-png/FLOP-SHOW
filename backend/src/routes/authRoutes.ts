import { Router, Request, Response } from 'express';
import { authService } from '../services/authService.js';
import { appInstallService } from '../services/appInstallService.js';
import { otpService } from '../services/otpService.js';
import { walletService } from '../services/walletService.js';
import { sessionService } from '../services/sessionService.js';
import { purchaseRepository } from '../repositories/purchaseRepository.js';
import { config } from '../config/env.js';
import { requireAuth, AuthenticatedRequest } from '../middlewares/authMiddleware.js';
import { authRateLimiter } from '../middlewares/rateLimitMiddleware.js';

export const authRouter = Router();

const USER_REFRESH_COOKIE = 'flops_refresh_token';
const ADMIN_REFRESH_COOKIE = 'flops_admin_refresh_token';

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function setRefreshTokenCookie(res: Response, refreshToken: string, isAdmin = false): void {
  const name = isAdmin ? ADMIN_REFRESH_COOKIE : USER_REFRESH_COOKIE;
  res.cookie(name, refreshToken, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'strict',
    path: '/api/auth',
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshTokenCookies(res: Response): void {
  for (const name of [USER_REFRESH_COOKIE, ADMIN_REFRESH_COOKIE]) {
    res.clearCookie(name, {
      httpOnly: true,
      secure: config.isProd,
      sameSite: 'strict',
      path: '/api/auth',
    });
  }
}

function extractRefreshToken(req: Request): string {
  const bodyToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
  if (bodyToken) return bodyToken;

  const headerToken = typeof req.headers['x-refresh-token'] === 'string'
    ? req.headers['x-refresh-token'].trim()
    : '';
  if (headerToken) return headerToken;

  const cookies = parseCookies(req);
  const scopeHint = String(req.headers['x-auth-scope'] || req.body?.scope || '').toLowerCase();
  if (scopeHint === 'admin') {
    return cookies[ADMIN_REFRESH_COOKIE] || cookies[USER_REFRESH_COOKIE] || '';
  }
  return cookies[USER_REFRESH_COOKIE] || cookies[ADMIN_REFRESH_COOKIE] || '';
}

// POST /api/auth/register
authRouter.post('/register', authRateLimiter, async (req, res, next) => {
  try {
    const { name, email, phone, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPhoneDigits = typeof phone === 'string' || typeof phone === 'number'
      ? String(phone).replace(/\D/g, '')
      : '';
    if (!cleanEmail || !cleanPhoneDigits) {
      res.status(400).json({
        error: {
          code: 'MISSING_FIELDS',
          message: 'Email address and 10-digit mobile number are both required.',
        },
      });
      return;
    }
    const result = await authService.register({ name, email: cleanEmail, phone: cleanPhoneDigits, password });
    const session = await sessionService.createSession(result.user.id, req);
    const accessToken = authService.generateToken(result.user, {
      sessionId: session.sessionId,
      sessionVersion: session.sessionVersion,
    });
    const wallet = await walletService.getBalance(result.user.id);
    const appInstallReward = await appInstallService
      .evaluateAndGrantApkInstallReward({ req, userId: result.user.id, userRole: result.user.role })
      .catch(() => ({ granted: false }));

    setRefreshTokenCookie(res, session.refreshToken, false);
    res.status(201).json({
      user: result.user,
      token: accessToken,
      refreshToken: session.refreshToken,
      wallet,
      appInstallReward,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
authRouter.post('/login', authRateLimiter, async (req, res, next) => {
  try {
    const { email, username, identifier, phone, password } = req.body || {};
    const finalIdentifier = (username || identifier || email || phone || '').toString().trim();
    const result = await authService.login({ email: finalIdentifier, password });
    const session = await sessionService.createSession(result.user.id, req);
    const accessToken = authService.generateToken(result.user, {
      sessionId: session.sessionId,
      sessionVersion: session.sessionVersion,
    });
    const wallet = await walletService.getBalance(result.user.id);
    const appInstallReward = await appInstallService
      .evaluateAndGrantApkInstallReward({ req, userId: result.user.id, userRole: result.user.role })
      .catch(() => ({ granted: false }));

    setRefreshTokenCookie(res, session.refreshToken, result.user.role === 'ADMIN');
    res.json({
      user: result.user,
      token: accessToken,
      refreshToken: session.refreshToken,
      wallet,
      appInstallReward,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/admin-login (and aliases)
export const handleAdminLogin = async (req: any, res: any, _next: any) => {
  try {
    const body = req.body || {};

    const rawId = (body.adminId || body.id || body.username || body.identifier || body.email || '').toString().trim().toLowerCase();
    const rawPassword = (body.adminPassword || body.password || '').toString();

    if (!rawId || !rawPassword) {
      res.status(400).json({
        success: false,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'Admin ID/email and password are required.'
        }
      });
      return;
    }

    const result = await authService.adminLogin({
      adminId: rawId,
      adminPassword: rawPassword,
    });

    const session = await sessionService.createSession(result.user.id, req);
    const accessToken = authService.generateToken(result.user, {
      sessionId: session.sessionId,
      sessionVersion: session.sessionVersion,
    });

    setRefreshTokenCookie(res, session.refreshToken, true);
    res.json({
      success: true,
      user: result.user,
      token: accessToken,
      refreshToken: session.refreshToken,
    });
  } catch (err: any) {
    const statusCode = err.statusCode || 500;
    res.status(statusCode).json({
      success: false,
      error: {
        code: statusCode === 401 ? 'INVALID_CREDENTIALS'
             : statusCode === 403 ? 'ACCOUNT_SUSPENDED'
             : statusCode === 400 ? 'MISSING_CREDENTIALS'
             : 'LOGIN_ERROR',
        message: statusCode === 401 ? 'Invalid credentials.' : (err.message || 'An unexpected error occurred during login.')
      }
    });
  }
};

authRouter.post('/admin-login', authRateLimiter, handleAdminLogin);
authRouter.post('/admin/login', authRateLimiter, handleAdminLogin);

// Rate-limited generic-response protection for OTP / password reset endpoints
authRouter.post('/send-otp', authRateLimiter, async (req, res) => {
  const { email, phone, identifier } = req.body || {};
  const target = String(identifier || email || phone || '').trim();
  if (!target) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Email or mobile number is required.' } });
    return;
  }
  res.json({
    success: true,
    message: 'If an account matches those details, a verification instruction has been processed.',
  });
});

authRouter.post('/verify-otp', authRateLimiter, (_req, res) => {
  res.status(400).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.' } });
});

// Password Reset via Email OR Mobile Number
authRouter.post('/forgot-password', authRateLimiter, async (req, res, next) => {
  try {
    const { email, phone, identifier } = req.body || {};
    const target = String(identifier || email || phone || '').trim();
    const challenge = await authService.requestPasswordReset(target);
    res.json({ success: true, ...challenge });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, async (req, res, next) => {
  try {
    const { identifier, email, phone, verificationContact, newPassword } = req.body || {};
    const target = String(identifier || email || phone || '').trim();
    await authService.completePasswordReset({
      identifier: target,
      verificationContact: typeof verificationContact === 'string' ? verificationContact : '',
      newPassword: typeof newPassword === 'string' ? newPassword : '',
    });
    res.json({
      success: true,
      message: 'Password reset successfully! Please sign in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me (validates session, refreshes short-lived access JWT, and returns active entitlements)
authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');

    const user = await authService.getUserProfile(req.user!.id);
    if (!user) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found.' } });
      return;
    }

    const [wallet, versionInfo, allPurchases] = await Promise.all([
      walletService.getBalance(user.id),
      sessionService.getUserSessionVersion(user.id),
      purchaseRepository.getPurchasesByUser(user.id).catch(() => []),
    ]);

    const unlockedContentIds = Array.from(
      new Set(
        allPurchases
          .filter(p => !p.is_expired)
          .flatMap(p => {
            const ids: string[] = [];
            if (p.content_id) ids.push(p.content_id);
            if (p.canonical_content_id) ids.push(p.canonical_content_id);
            if (p.slug) ids.push(p.slug);
            if (p.tmdb_id) {
              ids.push(String(p.tmdb_id), `tmdb-tv-${p.tmdb_id}`, `tmdb-movie-${p.tmdb_id}`);
            }
            return ids;
          })
      )
    );

    const appInstallReward = await appInstallService
      .evaluateAndGrantApkInstallReward({ req, userId: user.id, userRole: user.role })
      .catch(() => ({ granted: false }));

    const refreshedToken = authService.generateToken(user, {
      sessionId: req.user!.sid,
      sessionVersion: versionInfo?.sessionVersion ?? req.user!.sv,
    });
    res.json({
      user,
      wallet,
      token: refreshedToken,
      purchases: allPurchases,
      unlockedContentIds,
      appInstallReward,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/refresh (rotates refresh token with replay-attack revocation + issues fresh short-lived JWT)
authRouter.post('/refresh', async (req: Request, res: Response, next) => {
  try {
    const refreshToken = extractRefreshToken(req);
    if (refreshToken) {
      const rotated = await sessionService.rotateSession(refreshToken, req);
      const user = await authService.getUserProfile(rotated.userId);
      if (!user) {
        await sessionService.revokeAllUserSessions(rotated.userId, 'missing_user');
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Session invalid.' } });
        return;
      }
      const wallet = await walletService.getBalance(user.id);
      const accessToken = authService.generateToken(user, {
        sessionId: rotated.sessionId,
        sessionVersion: rotated.sessionVersion,
      });
      setRefreshTokenCookie(res, rotated.refreshToken, user.role === 'ADMIN');
      res.json({
        success: true,
        user,
        wallet,
        token: accessToken,
        refreshToken: rotated.refreshToken,
      });
      return;
    }

    // Legacy transition path: if a client holds a valid, unrevoked Bearer access JWT without refresh token yet,
    // upgrade them once to a rotating session instead of forcing sudden sign-out on live deploy.
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.substring(7).trim();
      const payload = authService.verifyToken(bearer);
      const active = await sessionService.isAccessTokenSessionActive(payload.id, payload.sv, payload.sid);
      if (active) {
        const user = await authService.getUserProfile(payload.id);
        if (user) {
          const session = await sessionService.createSession(user.id, req);
          const wallet = await walletService.getBalance(user.id);
          const accessToken = authService.generateToken(user, {
            sessionId: session.sessionId,
            sessionVersion: session.sessionVersion,
          });
          setRefreshTokenCookie(res, session.refreshToken, user.role === 'ADMIN');
          res.json({
            success: true,
            user,
            wallet,
            token: accessToken,
            refreshToken: session.refreshToken,
          });
          return;
        }
      }
    }

    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Valid session or refresh token is required.' },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/admin-quick-login (verifies remembered admin session and issues active session)
authRouter.post('/admin-quick-login', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const user = await authService.getUserProfile(req.user!.id);
    if (!user || user.role !== 'ADMIN') {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Access denied: Administrator privileges required.'
        }
      });
      return;
    }

    const session = await sessionService.createSession(user.id, req);
    const freshToken = authService.generateToken(user, {
      sessionId: session.sessionId,
      sessionVersion: session.sessionVersion,
    });
    setRefreshTokenCookie(res, session.refreshToken, true);
    res.json({
      success: true,
      user,
      token: freshToken,
      refreshToken: session.refreshToken,
      message: 'Quick login successful.'
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/change-password
authRouter.post('/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    await authService.changePassword(req.user!.id, currentPassword, newPassword);
    const user = await authService.getUserProfile(req.user!.id);
    let freshToken: string | undefined;
    let refreshToken: string | undefined;
    if (user) {
      const session = await sessionService.createSession(user.id, req);
      freshToken = authService.generateToken(user, {
        sessionId: session.sessionId,
        sessionVersion: session.sessionVersion,
      });
      refreshToken = session.refreshToken;
      setRefreshTokenCookie(res, session.refreshToken, user.role === 'ADMIN');
    }
    res.json({
      success: true,
      message: 'Password changed successfully. Other active sessions have been signed out.',
      ...(freshToken ? { token: freshToken } : {}),
      ...(refreshToken ? { refreshToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/profile
authRouter.put('/profile', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const { name, email, phone } = req.body || {};
    const user = await authService.updateProfile(req.user!.id, name, email, phone);
    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
});

// 2-Step OTP Flow for Profile Email / Mobile Change
authRouter.post('/profile-change/send-current-otp', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const channel = req.body?.channel === 'sms' ? 'sms' : 'email';
    const challenge = await otpService.sendStep1CurrentContactOtp({
      userId: req.user!.id,
      channel,
    });
    res.json({ success: true, ...challenge });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/profile-change/verify-current-otp', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const challengeId = String(req.body?.challengeId || '').trim();
    const otp = String(req.body?.otp || '').trim();
    const result = await otpService.verifyStep1CurrentContactOtp({
      userId: req.user!.id,
      challengeId,
      otp,
    });
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/profile-change/send-new-otp', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const step1Token = String(req.body?.step1Token || '').trim();
    const field = req.body?.field === 'phone' ? 'phone' : 'email';
    const newValue = String(req.body?.newValue || '').trim();
    const challenge = await otpService.sendStep2NewContactOtp({
      userId: req.user!.id,
      step1Token,
      field,
      newValue,
    });
    res.json({ success: true, ...challenge });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/profile-change/complete', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    const challengeId = String(req.body?.challengeId || '').trim();
    const step1Token = String(req.body?.step1Token || '').trim();
    const otp = String(req.body?.otp || '').trim();
    const updatedInfo = await otpService.completeStep2ContactUpdate({
      userId: req.user!.id,
      challengeId,
      step1Token,
      otp,
    });
    const user = await authService.getUserProfile(req.user!.id);
    res.json({
      success: true,
      message: `${updatedInfo.field === 'phone' ? 'Mobile number' : 'Email address'} updated and verified successfully!`,
      ...updatedInfo,
      user,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
authRouter.post('/logout', async (req, res) => {
  const refreshToken = extractRefreshToken(req);
  if (refreshToken) {
    await sessionService.revokeSessionByToken(refreshToken);
  }
  clearRefreshTokenCookies(res);
  res.json({ success: true, message: 'Signed out successfully.' });
});

// POST /api/auth/logout-all (immediately invalidates all sessions & access tokens across all devices)
authRouter.post('/logout-all', requireAuth, async (req: AuthenticatedRequest, res: Response, next) => {
  try {
    await sessionService.revokeAllUserSessions(req.user!.id, 'user_logout_all');
    clearRefreshTokenCookies(res);
    res.json({
      success: true,
      message: 'Signed out from all devices successfully.',
    });
  } catch (err) {
    next(err);
  }
});
