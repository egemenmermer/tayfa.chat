/** Signup tokens issued by the Tayfa access broker; the same value travels in every link form. */
export const INVITE_TOKEN_PATTERN = /^[a-f0-9]{64}$/;
/** Older broker tickets and upstream community invitations accepted from legacy links. */
export const LEGACY_INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{2,128}$/;
export const INVITE_LINK_MAX_USES = 10;
export const INVITE_LINK_DAYS = 7;
/** Active links per community; any member with the invite permission may create one. */
export const INVITE_LINKS_PER_SPACE = 50;
export const INVITE_LINK_PATH = '/davet/';

export interface InviteLink {
  serverUrl: string;
  code: string;
}

/**
 * The Tayfa community server is reached by its address, while people should see the domain in the
 * links they share. Sessions stay on `connect`: the server advertises its gateway and file URLs
 * there, and clients reject a gateway on another host. Only exact origins match, so self-hosted
 * servers are unaffected.
 */
const SHARE_ORIGINS = [{ connect: 'https://62.238.119.134', share: 'https://app.tayfa.chat' }];

const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * Same acceptance rules as the Stoat adapter's instance URL check: HTTPS, or HTTP on loopback for
 * development; no credentials, query or fragment; an optional `/api` suffix is kept. A share-only
 * origin resolves to the origin clients connect to.
 */
export function inviteServerUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname))) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !['', '/', '/api', '/api/'].includes(url.pathname)
    )
      return null;
    const origin = SHARE_ORIGINS.find((entry) => entry.share === url.origin)?.connect ?? url.origin;
    return origin + (url.pathname.startsWith('/api') ? '/api' : '');
  } catch {
    return null;
  }
}

/** The origin clients connect to for an invitation; it never carries the `/api` suffix. */
export function inviteOrigin(serverUrl: string): string | null {
  const server = inviteServerUrl(serverUrl);
  return server ? new URL(server).origin : null;
}

/** The origin people see: the domain when the server has one, otherwise its own origin. */
export function inviteShareOrigin(serverUrl: string): string | null {
  const origin = inviteOrigin(serverUrl);
  return SHARE_ORIGINS.find((entry) => entry.connect === origin)?.share ?? origin;
}

/** Shareable link that opens a landing page with download and "open in Tayfa" steps. */
export function inviteShareLink(serverUrl: string, token: string): string | null {
  const origin = inviteShareOrigin(serverUrl);
  return origin && INVITE_TOKEN_PATTERN.test(token) ? `${origin}${INVITE_LINK_PATH}${token}` : null;
}

/** Desktop deep link for the same invitation; used by the landing page's "open" button. */
export function inviteAppLink(serverUrl: string, token: string): string | null {
  const origin = inviteOrigin(serverUrl);
  if (!origin || !LEGACY_INVITE_CODE_PATTERN.test(token)) return null;
  return `rooms://invite?server=${encodeURIComponent(origin)}&code=${encodeURIComponent(token)}`;
}

function parseAppLink(url: URL): InviteLink | null {
  if (
    url.hostname !== 'invite' ||
    !['', '/'].includes(url.pathname) ||
    url.username ||
    url.password ||
    url.hash ||
    [...url.searchParams.keys()].some((key) => !['server', 'code'].includes(key)) ||
    url.searchParams.getAll('server').length !== 1 ||
    url.searchParams.getAll('code').length !== 1
  )
    return null;
  const serverUrl = inviteServerUrl(url.searchParams.get('server') ?? '');
  const code = url.searchParams.get('code') ?? '';
  return serverUrl && LEGACY_INVITE_CODE_PATTERN.test(code) ? { serverUrl, code } : null;
}

function parseShareLink(url: URL): InviteLink | null {
  if (url.username || url.password) return null;
  const origin = inviteOrigin(url.origin);
  const match = /^\/davet\/([a-f0-9]{64})\/?$/.exec(url.pathname);
  // Messengers append tracking parameters or fragments; the token alone identifies the invitation.
  return origin && match ? { serverUrl: origin, code: match[1] } : null;
}

/**
 * Accepts `rooms://invite?server=…&code=…`, `https://<server>/davet/<token>` and, only when a
 * fallback server is known, a bare token pasted on its own.
 */
export function parseInviteLink(
  raw: string,
  options: { fallbackServer?: string } = {},
): InviteLink | null {
  const value = raw.trim().replace(/^<|>$/g, '');
  if (!value || value.length > 4096) return null;
  if (INVITE_TOKEN_PATTERN.test(value)) {
    const serverUrl = options.fallbackServer ? inviteServerUrl(options.fallbackServer) : null;
    return serverUrl ? { serverUrl, code: value } : null;
  }
  try {
    const url = new URL(value);
    if (url.protocol === 'rooms:') return parseAppLink(url);
    if (url.protocol === 'https:' || url.protocol === 'http:') return parseShareLink(url);
    return null;
  } catch {
    return null;
  }
}
