import { describe, expect, it, vi } from 'vitest';
import { GMAIL_SCOPE, finishGmailConnect, startGmailConnect } from '../src/lib/gmail.js';

const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};
const where = { origin: 'https://s.test', pathname: '/app/' };

describe('connecting the Gmail permission', () => {
  it('asks Google for the send-only permission with offline access, and remembers that a connection is under way', async () => {
    const storage = memory();
    const signInWithOAuth = vi.fn(async () => ({ error: null }));
    await startGmailConnect({ auth: { signInWithOAuth } }, storage, where);
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'https://s.test/app/', scopes: GMAIL_SCOPE, queryParams: { access_type: 'offline', prompt: 'consent' } },
    });
    expect(GMAIL_SCOPE).toBe('https://www.googleapis.com/auth/gmail.send');
    expect(storage.getItem('calcettagic.connectGmail')).toBe('1');
  });

  it('forgets the pending connection when the sign-in cannot start', async () => {
    const storage = memory();
    await expect(startGmailConnect({ auth: { signInWithOAuth: async () => ({ error: { message: 'no' } }) } }, storage, where)).rejects.toThrow('no');
    expect(storage.getItem('calcettagic.connectGmail')).toBeNull();
  });

  it('hands the permission to the server once, only when a connection was started, and never keeps it', async () => {
    const storage = memory();
    const save = vi.fn(async () => ({ email: 'a@gmail.com' }));
    expect(await finishGmailConnect({ provider_refresh_token: 'rt-123456789' }, save, storage)).toBeNull();
    expect(save).not.toHaveBeenCalled();

    storage.setItem('calcettagic.connectGmail', '1');
    expect(await finishGmailConnect({ provider_refresh_token: 'rt-123456789' }, save, storage)).toEqual({ ok: true, message: expect.stringContaining('a@gmail.com') });
    expect(save).toHaveBeenCalledWith('rt-123456789');
    expect(await finishGmailConnect({ provider_refresh_token: 'rt-123456789' }, save, storage)).toBeNull();
  });

  it('explains what went wrong when Google gives no permission or the server refuses it', async () => {
    const storage = memory();
    storage.setItem('calcettagic.connectGmail', '1');
    const none = await finishGmailConnect({ user: {} }, vi.fn(), storage);
    expect(none.ok).toBe(false);
    expect(none.message).toContain('riprova');

    storage.setItem('calcettagic.connectGmail', '1');
    const refused = await finishGmailConnect({ provider_refresh_token: 'rt-123456789' }, async () => { throw new Error('Solo un admin può collegare il Gmail'); }, storage);
    expect(refused).toEqual({ ok: false, message: 'Solo un admin può collegare il Gmail' });
  });
});
