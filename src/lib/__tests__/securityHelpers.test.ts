/**
 * @jest-environment node
 */
jest.mock('next/headers', () => ({ headers: jest.fn() }));

import { toCsv } from '@/lib/csv';
import { clientError, userError } from '@/lib/apiErrors';
import { emailSafeTeamName } from '@/lib/deliverInvite';
import { configuredBaseUrl } from '@/lib/absoluteUrl';
import { isSameOriginRequest } from '@/lib/sameOrigin';

describe('toCsv formula escaping', () => {
  it('keeps user-entered formulas as text', () => {
    const csv = toCsv(
      [
        { name: '=HYPERLINK("https://evil.example","Click")' },
        { name: '+1+1' },
        { name: '-2+3' },
        { name: '@SUM(A1)' },
        { name: 'Normal Name' },
      ],
      ['name']
    );
    const lines = csv.split('\n').slice(1);
    expect(lines[0]).toBe(`"'=HYPERLINK(""https://evil.example"",""Click"")"`);
    expect(lines[1]).toBe("'+1+1");
    expect(lines[2]).toBe("'-2+3");
    expect(lines[3]).toBe("'@SUM(A1)");
    expect(lines[4]).toBe('Normal Name');
  });

  it('leaves real numbers alone', () => {
    expect(toCsv([{ diff: -5 }], ['diff'])).toBe('diff\n-5');
  });
});

describe('clientError', () => {
  it('passes through deliberate 4xx messages', () => {
    expect(clientError(userError('Team not found', 404), 'Failed')).toEqual({
      status: 404,
      message: 'Team not found',
    });
  });

  it('hides unexpected errors behind the fallback', () => {
    const dbError = Object.assign(new Error('relation "teams" does not exist'), { code: '42P01' });
    expect(clientError(dbError, 'Failed to load')).toEqual({ status: 500, message: 'Failed to load' });
    expect(clientError(null, 'Failed')).toEqual({ status: 500, message: 'Failed' });
  });
});

describe('emailSafeTeamName', () => {
  it('keeps ordinary team names', () => {
    expect(emailSafeTeamName("St. Mary's Spikers")).toBe("St. Mary's Spikers");
  });

  it('drops names that carry links or addresses', () => {
    expect(emailSafeTeamName('Account suspended, visit evil.com')).toBe('your team');
    expect(emailSafeTeamName('https://x.io')).toBe('your team');
    expect(emailSafeTeamName('mail me@x')).toBe('your team');
  });

  it('truncates very long names', () => {
    const name = emailSafeTeamName('A'.repeat(200));
    expect(name.length).toBeLessThanOrEqual(60);
    expect(name.endsWith('…')).toBe(true);
  });
});

describe('configuredBaseUrl', () => {
  it('prefers explicit config', () => {
    expect(configuredBaseUrl({ NEXT_PUBLIC_APP_URL: 'https://lms.example.org/' } as any)).toBe(
      'https://lms.example.org'
    );
  });

  it('ignores a localhost value on Vercel and uses the production domain', () => {
    expect(
      configuredBaseUrl({
        VERCEL: '1',
        VERCEL_ENV: 'production',
        NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
        VERCEL_PROJECT_PRODUCTION_URL: 'gmcc-league-management-system.vercel.app',
      } as any)
    ).toBe('https://gmcc-league-management-system.vercel.app');
  });

  it('returns null when nothing is configured (local dev falls back to the request host)', () => {
    expect(configuredBaseUrl({} as any)).toBeNull();
  });
});

describe('isSameOriginRequest', () => {
  const req = (headers: Record<string, string>) =>
    new Request('https://app.example.com/x', { method: 'POST', headers });

  it('accepts matching origin and host', () => {
    expect(isSameOriginRequest(req({ host: 'app.example.com', origin: 'https://app.example.com' }))).toBe(true);
  });

  it('rejects another site', () => {
    expect(isSameOriginRequest(req({ host: 'app.example.com', origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOriginRequest(req({ host: 'app.example.com', origin: 'null' }))).toBe(false);
  });

  it('rejects origin-less requests the browser marks as cross-site', () => {
    expect(isSameOriginRequest(req({ host: 'app.example.com', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOriginRequest(req({ host: 'app.example.com' }))).toBe(true);
  });
});
