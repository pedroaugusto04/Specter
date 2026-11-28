import type { PlaywrightStorageState } from '../types/session.js';

export interface SessionExpiryInspection {
  isExpired: boolean;
  reason?: 'COOKIES_EXPIRED' | 'JWT_EXPIRED' | 'AUTH_STATUS_CODE';
  detail?: string;
}

function parseHostname(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function domainMatches(cookieDomain: string, targetHost: string): boolean {
  const normalizedCookieDomain = cookieDomain.startsWith('.')
    ? cookieDomain.slice(1).toLowerCase()
    : cookieDomain.toLowerCase();
  const normalizedTargetHost = targetHost.toLowerCase();
  return (
    normalizedTargetHost === normalizedCookieDomain ||
    normalizedTargetHost.endsWith('.' + normalizedCookieDomain)
  );
}

function decodeJwtExpMs(rawValue: string): number | null {
  let token = rawValue;
  if (!token.startsWith('ey') && token.includes('%')) {
    try {
      token = decodeURIComponent(token);
    } catch {
      // Keep original
    }
  }

  if (!token.startsWith('ey') || !token.includes('.')) return null;

  const parts = token.split('.');
  const b64Payload = parts[1];
  if (parts.length !== 3 || !b64Payload) return null;

  try {
    const payload = JSON.parse(Buffer.from(b64Payload, 'base64').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

interface JwtExpirySummary {
  hasValidJwt: boolean;
  firstExpiredDetail?: string;
}

function isCookieExpired(cookie: PlaywrightStorageState['cookies'][number], nowMs: number): boolean {
  return cookie.expires > 0 && cookie.expires * 1000 <= nowMs;
}

function inspectCookies(
  cookies: PlaywrightStorageState['cookies'],
  targetHost: string,
  nowMs: number
): {
  relevantCount: number;
  cookiesWithExpiryCount: number;
  expiredCookiesCount: number;
  hasValidPersistentCookie: boolean;
  jwt: JwtExpirySummary;
} {
  const relevantCookies = (cookies ?? []).filter((cookie) =>
    domainMatches(cookie.domain, targetHost)
  );

  let hasValidJwt = false;
  let firstExpiredDetail: string | undefined;
  let hasValidPersistentCookie = false;
  let cookiesWithExpiryCount = 0;
  let expiredCookiesCount = 0;

  for (const cookie of relevantCookies) {
    if (cookie.expires > 0) {
      cookiesWithExpiryCount += 1;
      if (isCookieExpired(cookie, nowMs)) {
        expiredCookiesCount += 1;
      }
    }

    const expMs = cookie.value ? decodeJwtExpMs(cookie.value) : null;
    if (expMs !== null) {
      if (expMs > nowMs && !isCookieExpired(cookie, nowMs)) {
        hasValidJwt = true;
      } else if (expMs <= nowMs && !firstExpiredDetail) {
        firstExpiredDetail = `Auth token in cookie (${cookie.name}) expired at ${new Date(expMs).toISOString()}.`;
      }
      continue;
    }

    if (cookie.expires > 0 && cookie.expires * 1000 > nowMs) {
      hasValidPersistentCookie = true;
    }
  }

  return {
    relevantCount: relevantCookies.length,
    cookiesWithExpiryCount,
    expiredCookiesCount,
    hasValidPersistentCookie,
    jwt: { hasValidJwt, firstExpiredDetail },
  };
}

function inspectLocalStorageJwtTokens(
  origins: PlaywrightStorageState['origins'],
  targetHost: string,
  nowMs: number
): JwtExpirySummary {
  let hasValidJwt = false;
  let firstExpiredDetail: string | undefined;

  for (const originEntry of origins ?? []) {
    const originHost = parseHostname(originEntry.origin);
    if (!originHost) continue;
    if (!domainMatches(originHost, targetHost) && !domainMatches(targetHost, originHost)) {
      continue;
    }

    for (const item of originEntry.localStorage ?? []) {
      const expMs = item.value ? decodeJwtExpMs(item.value) : null;
      if (expMs === null) continue;

      if (expMs > nowMs) {
        hasValidJwt = true;
      } else if (!firstExpiredDetail) {
        firstExpiredDetail = `Auth token in localStorage (${item.name}) expired at ${new Date(expMs).toISOString()}.`;
      }
    }
  }

  return { hasValidJwt, firstExpiredDetail };
}

/**
 * 100% deterministic check of cookie expiration timestamps (RFC 6265)
 * and JWT exp claims (RFC 7519) in cookies and localStorage.
 * Runs before browser launch to avoid wasting resources on guaranteed-dead sessions.
 * Keeps the session alive if a longer-lived valid token (e.g. refresh token) is present.
 */
export function inspectStorageStateExpiry(
  storageState: PlaywrightStorageState,
  targetUrl: string,
  nowMs = Date.now()
): SessionExpiryInspection {
  const targetHost = parseHostname(targetUrl);
  if (!targetHost) return { isExpired: false };

  const cookieSummary = inspectCookies(storageState.cookies, targetHost, nowMs);
  const localStorageJwt = inspectLocalStorageJwtTokens(storageState.origins, targetHost, nowMs);

  const hasValidJwt = cookieSummary.jwt.hasValidJwt || localStorageJwt.hasValidJwt;
  if (hasValidJwt) {
    return { isExpired: false };
  }

  const firstExpiredJwtDetail =
    cookieSummary.jwt.firstExpiredDetail ?? localStorageJwt.firstExpiredDetail;
  if (firstExpiredJwtDetail) {
    if (cookieSummary.hasValidPersistentCookie) {
      return { isExpired: false };
    }
    return {
      isExpired: true,
      reason: 'JWT_EXPIRED',
      detail: firstExpiredJwtDetail,
    };
  }

  if (
    cookieSummary.cookiesWithExpiryCount > 0 &&
    cookieSummary.expiredCookiesCount === cookieSummary.relevantCount
  ) {
    return {
      isExpired: true,
      reason: 'COOKIES_EXPIRED',
      detail: `All ${cookieSummary.relevantCount} session cookies for ${targetHost} expired.`,
    };
  }

  return { isExpired: false };
}

/**
 * Deterministic check if HTTP status represents authentication/authorization rejection (RFC 7235).
 */
export function isAuthFailureStatusCode(statusCode?: number | null): boolean {
  return statusCode === 401 || statusCode === 403;
}
