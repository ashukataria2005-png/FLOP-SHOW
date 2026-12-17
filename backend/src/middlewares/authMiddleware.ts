import { Request, Response, NextFunction } from 'express';
import { authService, toSafeUser, isSuperAdminUser } from '../services/authService.js';
import { userRepository } from '../repositories/userRepository.js';
import { sessionService } from '../services/sessionService.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name?: string;
  role: 'USER' | 'ADMIN';
  is_super_admin?: boolean;
  permissions?: string[];
  status?: string;
  sid?: string;
  sv?: number;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication token is required. Please sign in.'
      }
    });
    return;
  }

  const token = authHeader.substring(7).trim();

  let payload: ReturnType<typeof authService.verifyToken>;
  try {
    payload = authService.verifyToken(token);
  } catch (jwtErr: any) {
    res.status(401).json({
      error: {
        code: 'INVALID_TOKEN',
        message: jwtErr?.message || 'Invalid or expired session. Please log in again.',
      },
    });
    return;
  }

  try {
    const sessionActive = await sessionService.isAccessTokenSessionActive(
      payload.id,
      payload.sv,
      payload.sid
    );
    if (!sessionActive) {
      res.status(401).json({
        error: {
          code: 'SESSION_REVOKED',
          message: 'Your session has been revoked or expired. Please sign in again.',
        },
      });
      return;
    }

    // On every admin request, strictly re-verify fresh DB permissions and active status
    if (payload.role === 'ADMIN') {
      const freshUser = (await userRepository.findById(payload.id)) ||
        (payload.email ? await userRepository.findByEmail(payload.email) : null);

      if (!freshUser) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Administrator account no longer exists. Please sign in again.'
          }
        });
        return;
      }

      // STRICT IMMUNITY CHECK: If user is verified as Super Admin (via is_super_admin === 1 or email match), NEVER trigger the 'Administrator account is suspended' block.
      const isSuper = isSuperAdminUser(freshUser);

      if (freshUser.status === 'SUSPENDED' && !isSuper) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Administrator account is suspended. Access denied.'
          }
        });
        return;
      }

      const safe = toSafeUser(freshUser);
      req.user = {
        id: safe.id,
        email: safe.email,
        name: safe.name,
        role: safe.role,
        is_super_admin: safe.is_super_admin,
        permissions: safe.permissions,
        status: safe.status,
        sid: payload.sid,
        sv: payload.sv,
      };
    } else {
      const statusInfo = await sessionService.getUserSessionVersion(payload.id);
      if (statusInfo && statusInfo.status === 'SUSPENDED') {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Your account has been suspended.',
          },
        });
        return;
      }
      req.user = payload;
    }

    // Sliding session refresh header for active users
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const tokenAgeSec = typeof payload.iat === 'number' ? Math.max(0, nowSec - payload.iat) : 999;
      if (req.user && tokenAgeSec >= 60) {
        const refreshedToken = authService.generateToken(
          {
            id: req.user.id,
            name: req.user.name || req.user.email,
            email: req.user.email,
            role: req.user.role,
            status: (req.user.status as any) || 'ACTIVE',
            is_super_admin: Boolean(req.user.is_super_admin),
            permissions: req.user.permissions || [],
            createdAt: '',
            updatedAt: '',
          },
          { sessionId: payload.sid, sessionVersion: payload.sv }
        );
        res.setHeader('X-Refreshed-Token', refreshedToken);
      }
    } catch {
      // Ignore sliding header errors so core route continues cleanly
    }

    next();
  } catch (dbErr: any) {
    // NEVER convert a transient database/network error into HTTP 401
    console.warn('[authMiddleware] Transient session check failure (returning 503 instead of 401):', dbErr?.message || dbErr);
    res.status(503).json({
      error: {
        code: 'TEMPORARY_UNAVAILABLE',
        message: 'Temporary connection issue validating session. Please retry.',
      },
    });
  }
}

export function assertSelfOrAdmin(req: AuthenticatedRequest, targetUserId: string): boolean {
  if (!req.user) return false;
  if (req.user.role === 'ADMIN') return true;
  return req.user.id === targetUserId;
}

export async function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.substring(7).trim();
    try {
      const payload = authService.verifyToken(token);
      const sessionActive = await sessionService.isAccessTokenSessionActive(
        payload.id,
        payload.sv,
        payload.sid
      );
      if (!sessionActive) {
        next();
        return;
      }
      if (payload.role === 'ADMIN') {
        const freshUser = (await userRepository.findById(payload.id)) ||
          (payload.email ? await userRepository.findByEmail(payload.email) : null);
        if (freshUser && (freshUser.status !== 'SUSPENDED' || isSuperAdminUser(freshUser))) {
          const safe = toSafeUser(freshUser);
          req.user = {
            id: safe.id,
            email: safe.email,
            role: safe.role,
            is_super_admin: safe.is_super_admin,
            permissions: safe.permissions,
          };
        } else {
          req.user = payload;
        }
      } else {
        req.user = payload;
      }
    } catch {
      // Ignore token validation failure in optional auth
    }
  }

  next();
}
