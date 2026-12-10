import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken, getUserById } from '../services/auth.service.js';
import { ApiError } from '../utils/ApiError.js';

export const AUTH_COOKIE_NAME = 'virallens_token';

function extractToken(req: Request): string | null {
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer.length > 0) return bearer;
  }

  return null;
}

export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      throw new ApiError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const payload = verifyAccessToken(token);
    const user = await getUserById(payload.sub);

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name
    };
    next();
  } catch (error) {
    next(error);
  }
}
