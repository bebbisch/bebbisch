import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createOidcState, getOidcEndpoints, isOidcConfigured } from '$lib/server/auth';

export const GET: RequestHandler = async ({ cookies, url }) => {
	if (!isOidcConfigured()) {
		throw redirect(302, '/admin?error=oidc_not_configured');
	}

	const origin = process.env.CLOUDRON_APP_ORIGIN || process.env.ORIGIN || url.origin;
	const redirectUri = `${origin.replace(/\/$/, '')}/auth/callback`;
	const isSecure = origin.startsWith('https://');

	const { state, codeChallenge } = createOidcState(cookies, isSecure);
	const endpoints = await getOidcEndpoints();

	const authUrl = new URL(endpoints.authorizationEndpoint);
	authUrl.searchParams.set('client_id', process.env.CLOUDRON_OIDC_CLIENT_ID!);
	authUrl.searchParams.set('redirect_uri', redirectUri);
	authUrl.searchParams.set('response_type', 'code');
	authUrl.searchParams.set('scope', 'openid profile email');
	authUrl.searchParams.set('state', state);
	authUrl.searchParams.set('code_challenge', codeChallenge);
	authUrl.searchParams.set('code_challenge_method', 'S256');

	throw redirect(302, authUrl.toString());
};
