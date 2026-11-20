/**
 * @jest-environment node
 */
jest.mock('@/lib/firebaseAdmin', () => ({
  adminAuth: {
    verifyIdToken: jest.fn(),
    createSessionCookie: jest.fn(async () => 'session-cookie'),
  },
}));

import { POST } from '../auth/session/route';
import { adminAuth } from '@/lib/firebaseAdmin';

const auth = adminAuth as unknown as Record<string, jest.Mock>;
const now = () => Math.floor(Date.now() / 1000);

function sessionRequest(opts: { origin?: string | null; contentType?: string; body?: string } = {}) {
  const headers: Record<string, string> = {
    host: 'app.example.com',
    'content-type': opts.contentType ?? 'application/json',
  };
  if (opts.origin !== null) headers.origin = opts.origin ?? 'https://app.example.com';
  return new Request('https://app.example.com/api/auth/session', {
    method: 'POST',
    headers,
    body: opts.body ?? JSON.stringify({ idToken: 'token' }),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  auth.verifyIdToken.mockResolvedValue({ uid: 'u1', auth_time: now() - 10 });
});

describe('/api/auth/session', () => {
  it('creates a session cookie for a fresh same-origin sign-in', async () => {
    const res = await POST(sessionRequest());
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join(';')).toContain('fb:session=session-cookie');
  });

  it('rejects requests from another site', async () => {
    const res = await POST(sessionRequest({ origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });

  it('rejects form posts (non-JSON content types)', async () => {
    const res = await POST(
      sessionRequest({ contentType: 'text/plain', body: '{"idToken":"token"}' })
    );
    expect(res.status).toBe(403);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });

  it('rejects sign-ins older than five minutes', async () => {
    auth.verifyIdToken.mockResolvedValue({ uid: 'u1', auth_time: now() - 10 * 60 });
    const res = await POST(sessionRequest());
    expect(res.status).toBe(401);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });

  it('returns 401 for an invalid token instead of crashing', async () => {
    auth.verifyIdToken.mockRejectedValue(new Error('bad token'));
    const res = await POST(sessionRequest());
    expect(res.status).toBe(401);
  });
});
