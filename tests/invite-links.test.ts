import { describe, expect, it, vi } from 'vitest';
import {
  inviteAppLink,
  inviteOrigin,
  inviteServerUrl,
  inviteShareLink,
  parseInviteLink,
  resolveInvite,
} from '@rooms/social';
import { validateInstanceUrl } from '@rooms/stoat';

const token = 'a'.repeat(64);

describe('invitation links', () => {
  it('builds one https share link and the matching app link from the session server', () => {
    expect(inviteShareLink('https://friends.example/api', token)).toBe(
      `https://friends.example/davet/${token}`,
    );
    expect(inviteAppLink('https://friends.example', token)).toBe(
      `rooms://invite?server=https%3A%2F%2Ffriends.example&code=${token}`,
    );
    expect(inviteShareLink('http://127.0.0.1:4100', token)).toBe(
      `http://127.0.0.1:4100/davet/${token}`,
    );
    expect(inviteShareLink('http://friends.example', token)).toBeNull();
    expect(inviteShareLink('https://friends.example', 'not-a-token')).toBeNull();
  });

  it('prints the sharing domain a server names and ignores anything but a bare https origin', () => {
    const server = 'https://connect.example';
    expect(inviteShareLink(server, token, 'https://share.example')).toBe(
      `https://share.example/davet/${token}`,
    );
    for (const bad of [
      undefined,
      '',
      'http://share.example',
      'http://127.0.0.1:3000',
      'https://share.example/api',
      'https://share.example/path',
      'https://user:pass@share.example',
      'https://share.example/?a=1',
      'javascript:alert(1)',
    ])
      expect(inviteShareLink(server, token, bad)).toBe(`${server}/davet/${token}`);
    expect(inviteShareLink(server, 'not-a-token', 'https://share.example')).toBeNull();
  });

  it('reads an invitation again from the address its server names, once', async () => {
    const link = { serverUrl: 'https://share.example', code: token };
    const inspect = vi.fn(async (url: string) =>
      url === 'https://share.example'
        ? { name: 'page', serverUrl: 'https://connect.example' }
        : { name: 'server', serverUrl: 'https://third.example' },
    );
    expect(await resolveInvite(link, inspect)).toEqual({
      link: { serverUrl: 'https://connect.example', code: token },
      invite: { name: 'server', serverUrl: 'https://third.example' },
    });
    expect(inspect.mock.calls).toEqual([
      ['https://share.example', token],
      ['https://connect.example', token],
    ]);
  });

  it('keeps the link as it is when no other valid address is named', async () => {
    const link = { serverUrl: 'https://friends.example/api', code: token };
    for (const serverUrl of [
      undefined,
      'https://friends.example',
      'http://127.0.0.1:3000',
      'https://a:b@evil.example',
      'https://evil.example/path',
    ]) {
      const inspect = vi.fn(async () => ({ serverUrl }));
      expect((await resolveInvite(link, inspect)).link).toEqual(link);
      expect(inspect).toHaveBeenCalledTimes(1);
    }
  });

  it('round-trips share and app links', () => {
    const share = inviteShareLink('https://friends.example', token)!;
    const app = inviteAppLink('https://friends.example', token)!;
    expect(parseInviteLink(share)).toEqual({ serverUrl: 'https://friends.example', code: token });
    expect(parseInviteLink(app)).toEqual({ serverUrl: 'https://friends.example', code: token });
  });

  it('accepts pasted links with messenger noise and rejects lookalikes', () => {
    expect(parseInviteLink(` <https://friends.example/davet/${token}/?fbclid=x#top> `)).toEqual({
      serverUrl: 'https://friends.example',
      code: token,
    });
    for (const raw of [
      `http://friends.example/davet/${token}`,
      `https://user:pass@friends.example/davet/${token}`,
      `https://friends.example/invite/${token}`,
      `https://friends.example/davet/${token.slice(1)}`,
      `https://friends.example/davet/${token}/extra`,
      `ftp://friends.example/davet/${token}`,
      'https://friends.example/davet/',
      '',
    ])
      expect(parseInviteLink(raw)).toBeNull();
  });

  it('accepts a bare token only when the server is already known', () => {
    expect(parseInviteLink(token)).toBeNull();
    expect(parseInviteLink(token, { fallbackServer: 'https://friends.example' })).toEqual({
      serverUrl: 'https://friends.example',
      code: token,
    });
    expect(parseInviteLink('short-code', { fallbackServer: 'https://friends.example' })).toBeNull();
  });

  it('keeps legacy app links strict', () => {
    expect(
      parseInviteLink('rooms://invite?server=https%3A%2F%2Ffriends.example%2Fapi&code=Abcd_123'),
    ).toEqual({ serverUrl: 'https://friends.example/api', code: 'Abcd_123' });
    for (const raw of [
      'rooms://anything?server=https://friends.example&code=abc',
      'rooms://invite?server=file:///etc/passwd&code=abc',
      'rooms://invite?server=https://secret@friends.example&code=abc',
      'rooms://invite?server=https://friends.example&code=abc&code=def',
      'rooms://invite?server=https://friends.example&code=abc&shell=rm',
      'rooms://invite?server=https://friends.example&code=abc#x',
    ])
      expect(parseInviteLink(raw)).toBeNull();
  });

  it('applies the same server rules as the Stoat adapter', () => {
    for (const value of [
      'https://friends.example',
      'https://friends.example/',
      'https://friends.example/api',
      'http://127.0.0.1:3021',
      'http://localhost',
    ])
      expect(inviteServerUrl(value)).toBe(validateInstanceUrl(value));
    for (const value of [
      'http://friends.example',
      'https://friends.example/other',
      'https://friends.example/?x=1',
      'https://a:b@friends.example',
    ]) {
      expect(inviteServerUrl(value)).toBeNull();
      expect(() => validateInstanceUrl(value)).toThrow();
    }
    expect(inviteOrigin('https://friends.example/api')).toBe('https://friends.example');
  });
});
