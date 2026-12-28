import type { Express } from 'express';
import request from 'supertest';
import type { UserProfile } from '@finmanager/shared';

export interface TestUserSession {
  user: UserProfile;
  agent: ReturnType<typeof request.agent>;
}

export async function createAuthenticatedTestUser(
  app: Express,
  overrides: {
    email?: string;
    password?: string;
    name?: string;
  } = {},
): Promise<TestUserSession> {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = overrides.email ?? `user-${unique}@example.com`;
  const password = overrides.password ?? 'Password123!';
  const name = overrides.name ?? `Test User ${unique}`;

  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('X-Requested-With', 'FinManager')
    .send({ email, password, name, defaultCurrency: 'INR' });

  if (res.status !== 201) {
    throw new Error(`Failed to create test user: ${res.status} ${JSON.stringify(res.body)}`);
  }

  const body = res.body as { user: UserProfile };
  return { user: body.user, agent };
}

/**
 * Reusable helper for creating two isolated authenticated users (with separate cookie jars)
 * for multi-user data isolation tests.
 */
export async function createTwoTestUsers(
  app: Express,
): Promise<{ userA: TestUserSession; userB: TestUserSession }> {
  const [userA, userB] = await Promise.all([
    createAuthenticatedTestUser(app, { name: 'User Alpha' }),
    createAuthenticatedTestUser(app, { name: 'User Beta' }),
  ]);

  return { userA, userB };
}
