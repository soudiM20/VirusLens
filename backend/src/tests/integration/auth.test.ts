import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { connectDatabase, disconnectDatabase } from '../../config/db.js';
import { User } from '../../models/User.js';

describe('Authentication API (/api/auth)', () => {
  let mongoServer: MongoMemoryServer;
  const app = createApp();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await connectDatabase(mongoServer.getUri());
  });

  beforeEach(async () => {
    await User.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await mongoServer.stop();
  });

  it('registers a new user, hashes password, and sets HttpOnly JWT cookie', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Alice Johnson',
      email: 'Alice@Example.com',
      password: 'StrongPassword123!'
    });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      name: 'Alice Johnson',
      email: 'alice@example.com'
    });
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(typeof res.body.token).toBe('string');
    expect(res.headers['set-cookie']).toBeDefined();
    expect(res.headers['set-cookie'][0]).toContain('HttpOnly');

    const dbUser = await User.findOne({ email: 'alice@example.com' }).select('+passwordHash');
    expect(dbUser).not.toBeNull();
    expect(dbUser!.passwordHash).not.toBe('StrongPassword123!');
    expect(dbUser!.passwordHash.startsWith('$2')).toBe(true);
  });

  it('rejects duplicate email registration with 409', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'StrongPassword123!'
    });

    const dup = await request(app).post('/api/auth/register').send({
      name: 'Alice Two',
      email: 'ALICE@example.com',
      password: 'AnotherPassword123!'
    });

    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('logs in with valid credentials and rejects wrong password', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Bob Smith',
      email: 'bob@example.com',
      password: 'CorrectPassword123!'
    });

    const badLogin = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'WrongPassword!'
    });
    expect(badLogin.status).toBe(401);

    const goodLogin = await request(app).post('/api/auth/login').send({
      email: 'bob@example.com',
      password: 'CorrectPassword123!'
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.body.user.email).toBe('bob@example.com');
    expect(typeof goodLogin.body.token).toBe('string');
  });

  it('protects /api/auth/me and works with both Bearer token and cookie', async () => {
    const unauth = await request(app).get('/api/auth/me');
    expect(unauth.status).toBe(401);

    const agent = request.agent(app);
    const reg = await agent.post('/api/auth/register').send({
      name: 'Carol',
      email: 'carol@example.com',
      password: 'CarolPassword123!'
    });

    // Cookie auth
    const cookieMe = await agent.get('/api/auth/me');
    expect(cookieMe.status).toBe(200);
    expect(cookieMe.body.user.email).toBe('carol@example.com');

    // Bearer auth
    const bearerMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reg.body.token}`);
    expect(bearerMe.status).toBe(200);
    expect(bearerMe.body.user.email).toBe('carol@example.com');

    // Logout clears cookie
    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);

    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  it('returns health status on /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database).toBe('connected');
  });
});
