import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User, type IUser } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import type { LoginInput, RegisterInput } from '../validators/auth.validator.js';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  createdAt: Date;
}

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
}

const BCRYPT_ROUNDS = env.NODE_ENV === 'test' ? 6 : 12;

function toPublicUser(user: IUser): PublicUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    createdAt: user.createdAt
  };
}

export function signAccessToken(user: PublicUser): string {
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    name: user.name
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn']
  });
}

export function verifyAccessToken(token: string): JwtPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (typeof decoded === 'string' || !decoded.sub || typeof decoded.email !== 'string') {
      throw new ApiError(401, 'Invalid authentication token', 'INVALID_TOKEN');
    }
    return {
      sub: String(decoded.sub),
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : ''
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(401, 'Authentication token is invalid or expired', 'UNAUTHORIZED');
  }
}

export async function registerUser(
  input: RegisterInput
): Promise<{ user: PublicUser; token: string }> {
  const existing = await User.findOne({ email: input.email }).lean();
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const created = await User.create({
    name: input.name,
    email: input.email,
    passwordHash
  });

  const user = toPublicUser(created);
  const token = signAccessToken(user);
  return { user, token };
}

export async function loginUser(
  input: LoginInput
): Promise<{ user: PublicUser; token: string }> {
  const found = await User.findOne({ email: input.email }).select('+passwordHash');
  if (!found) {
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const isMatch = await bcrypt.compare(input.password, found.passwordHash);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const user = toPublicUser(found);
  const token = signAccessToken(user);
  return { user, token };
}

export async function getUserById(userId: string): Promise<PublicUser> {
  const found = await User.findById(userId);
  if (!found) {
    throw new ApiError(401, 'User account not found', 'UNAUTHORIZED');
  }
  return toPublicUser(found);
}
