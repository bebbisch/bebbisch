import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	consumeOidcState,
	getOidcEndpoints,
	isAllowedModerator,
	isOidcConfigured,
	setSessionCookie
} from '$lib/server/auth';

export const GET: RequestHandler = async ({ cookies, url }) => {
	if (!isOidcConfigured()) {
		throw redirect(302, '/admin?error=oidc_not_configured');
	}

	const code = url.searchParams.get('code');
	const state = url.searchParams.get('state');
	const oidcError = url.searchParams.get('error');

	if (oidcError || !code) {
		throw redirect(302, `/admin?error=${encodeURIComponent(oidcError || 'missing_code')}`);
	}

	const stateData = consumeOidcState(cookies, state);
	if (!stateData) {
		throw redirect(302, '/admin?error=invalid_state');
	}

	const origin = process.env.CLOUDRON_APP_ORIGIN || process.env.ORIGIN || url.origin;
	const redirectUri = `${origin.replace(/\/$/, '')}/auth/callback`;
	const isSecure = origin.startsWith('https://');

	const endpoints = await getOidcEndpoints();

	const tokenBody = new URLSearchParams({
		grant_type: 'authorization_code',
		code,
		redirect_uri: redirectUri,
		client_id: process.env.CLOUDRON_OIDC_CLIENT_ID!,
		client_secret: process.env.CLOUDRON_OIDC_CLIENT_SECRET!,
		code_verifier: stateData.codeVerifier
	});

	const tokenRes = await fetch(endpoints.tokenEndpoint, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/x-www-form-urlencoded',
			Accept: 'application/json'
		},
		body: tokenBody.toString()
	});

	if (!tokenRes.ok) {
		const errText = await tokenRes.text().catch(() => '');
		console.error('OIDC token exchange failed:', tokenRes.status, errText.slice(0, 200));
		throw redirect(302, '/admin?error=token_exchange_failed');
	}

	const tokenData = (await tokenRes.json()) as { access_token?: string };
	if (!tokenData.access_token) {
		throw redirect(302, '/admin?error=missing_access_token');
	}

	const userRes = await fetch(endpoints.userinfoEndpoint, {
		headers: {
			Authorization: `Bearer ${tokenData.access_token}`,
			Accept: 'application/json'
		}
	});

	if (!userRes.ok) {
		console.error('OIDC userinfo failed:', userRes.status);
		throw redirect(302, '/admin?error=userinfo_failed');
	}

	const profile = (await userRes.json()) as {
		sub?: string;
		name?: string;
		preferred_username?: string;
		email?: string;
	};

	const email = profile.email ?? '';
	const name = profile.name || profile.preferred_username || email || 'Cloudron User';
	const sub = profile.sub || email || name;

	setSessionCookie(
		cookies,
		{
			sub,
			name,
			email,
			isModerator: isAllowedModerator(email)
		},
		isSecure
	);

	throw redirect(302, '/admin');
};
