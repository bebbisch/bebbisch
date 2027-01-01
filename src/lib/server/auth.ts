import crypto from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import type { SessionUser } from '../../app';

const SESSION_COOKIE = 'bebbisch_session';
const OIDC_STATE_COOKIE = 'bebbisch_oidc_state';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

let fallbackSecret: string | null = null;

function getSessionSecret(): string {
	if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
	if (process.env.CLOUDRON_OIDC_CLIENT_SECRET) {
		return crypto
			.createHash('sha256')
			.update(`bebbisch:${process.env.CLOUDRON_OIDC_CLIENT_SECRET}`)
			.digest('hex');
	}
	if (!fallbackSecret) {
		fallbackSecret = crypto.randomBytes(32).toString('hex');
	}
	return fallbackSecret;
}

export function isOidcConfigured(): boolean {
	return Boolean(
		process.env.CLOUDRON_OIDC_CLIENT_ID &&
			process.env.CLOUDRON_OIDC_CLIENT_SECRET &&
			(process.env.CLOUDRON_OIDC_DISCOVERY_URL || process.env.CLOUDRON_OIDC_ISSUER)
	);
}

export function getOidcProviderName(): string {
	return process.env.CLOUDRON_OIDC_PROVIDER_NAME?.trim() || 'Cloudron';
}

export interface OidcEndpoints {
	authorizationEndpoint: string;
	tokenEndpoint: string;
	userinfoEndpoint: string;
	endSessionEndpoint?: string;
}

let cachedEndpoints: OidcEndpoints | null = null;

export async function getOidcEndpoints(): Promise<OidcEndpoints> {
	if (cachedEndpoints) return cachedEndpoints;

	const discoveryUrl =
		process.env.CLOUDRON_OIDC_DISCOVERY_URL ||
		(process.env.CLOUDRON_OIDC_ISSUER
			? `${process.env.CLOUDRON_OIDC_ISSUER.replace(/\/$/, '')}/.well-known/openid-configuration`
			: null);

	if (discoveryUrl) {
		const res = await fetch(discoveryUrl);
		if (res.ok) {
			const doc = (await res.json()) as Record<string, string | undefined>;
			if (doc.authorization_endpoint && doc.token_endpoint && doc.userinfo_endpoint) {
				cachedEndpoints = {
					authorizationEndpoint: doc.authorization_endpoint,
					tokenEndpoint: doc.token_endpoint,
					userinfoEndpoint: doc.userinfo_endpoint,
					endSessionEndpoint: doc.end_session_endpoint
				};
				return cachedEndpoints;
			}
		}
	}

	const authEndpoint =
		process.env.CLOUDRON_OIDC_AUTH_ENDPOINT || process.env.CLOUDRON_OIDC_AUTHORIZATION_ENDPOINT;
	const tokenEndpoint = process.env.CLOUDRON_OIDC_TOKEN_ENDPOINT;
	const profileEndpoint =
		process.env.CLOUDRON_OIDC_PROFILE_ENDPOINT || process.env.CLOUDRON_OIDC_USERINFO_ENDPOINT;

	if (!authEndpoint || !tokenEndpoint || !profileEndpoint) {
		throw new Error('Cloudron OIDC endpoints are not configured.');
	}

	cachedEndpoints = {
		authorizationEndpoint: authEndpoint,
		tokenEndpoint,
		userinfoEndpoint: profileEndpoint
	};
	return cachedEndpoints;
}

function signPayload(payloadB64: string): string {
	return crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
}

function encodeSignedCookie(data: unknown): string {
	const payloadB64 = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
	const sig = signPayload(payloadB64);
	return `${payloadB64}.${sig}`;
}

function decodeSignedCookie<T>(token: string | undefined): T | null {
	if (!token || !token.includes('.')) return null;
	const [payloadB64, sig] = token.split('.');
	if (!payloadB64 || !sig) return null;

	const expected = signPayload(payloadB64);
	const sigBuf = Buffer.from(sig);
	const expBuf = Buffer.from(expected);
	if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
		return null;
	}

	try {
		return JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
	} catch {
		return null;
	}
}

export function isAllowedModerator(email: string): boolean {
	const raw = process.env.ADMIN_EMAILS?.trim();
	if (!raw) return true; // All users granted Cloudron access to this app can moderate
	const allowed = raw
		.split(',')
		.map((s) => s.trim().toLowerCase())
		.filter(Boolean);
	return allowed.includes(email.toLowerCase());
}

export function setSessionCookie(cookies: Cookies, user: SessionUser, isSecure: boolean): void {
	const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;
	const value = encodeSignedCookie({ ...user, exp });
	cookies.set(SESSION_COOKIE, value, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure,
		maxAge: SESSION_MAX_AGE_SECONDS
	});
}

export function getSessionUser(cookies: Cookies): SessionUser | null {
	const token = cookies.get(SESSION_COOKIE);
	const parsed = decodeSignedCookie<SessionUser & { exp?: number }>(token);
	if (!parsed) return null;
	if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) {
		return null;
	}
	const isModerator = parsed.email
		? isAllowedModerator(parsed.email)
		: Boolean(parsed.isModerator && !process.env.ADMIN_EMAILS?.trim());
	return {
		sub: parsed.sub,
		name: parsed.name,
		email: parsed.email,
		isModerator
	};
}

export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Issues or validates a browser actor UUID cookie and returns a privacy-preserving SHA-256 hash
 * for deduplicating community votes and spam/privacy flags.
 */
export function resolveVoterActor(cookies: Cookies, isSecure: boolean): string {
	let raw = cookies.get('bebbisch-voter');
	if (!raw || !UUID_V4_RE.test(raw)) {
		raw = crypto.randomUUID();
	}
	cookies.set('bebbisch-voter', raw, {
		path: '/',
		sameSite: 'lax',
		httpOnly: true,
		secure: isSecure,
		maxAge: 31536000
	});
	return crypto
		.createHash('sha256')
		.update(`bebbisch:actor:${raw.toLowerCase()}`)
		.digest('hex');
}

export function createOidcState(cookies: Cookies, isSecure: boolean): {
	state: string;
	codeChallenge: string;
} {
	const state = crypto.randomBytes(24).toString('base64url');
	const codeVerifier = crypto.randomBytes(32).toString('base64url');
	const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

	const value = encodeSignedCookie({
		state,
		codeVerifier,
		exp: Math.floor(Date.now() / 1000) + 600
	});

	cookies.set(OIDC_STATE_COOKIE, value, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecure,
		maxAge: 600
	});

	return { state, codeChallenge };
}

export function consumeOidcState(
	cookies: Cookies,
	returnedState: string | null
): { codeVerifier: string } | null {
	const token = cookies.get(OIDC_STATE_COOKIE);
	cookies.delete(OIDC_STATE_COOKIE, { path: '/' });
	if (!token || !returnedState) return null;

	const parsed = decodeSignedCookie<{ state: string; codeVerifier: string; exp: number }>(token);
	if (!parsed) return null;
	if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
	if (parsed.state !== returnedState) return null;

	return { codeVerifier: parsed.codeVerifier };
}
