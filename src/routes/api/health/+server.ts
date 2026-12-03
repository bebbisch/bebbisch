import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import pkg from '../../../../package.json';
import { isOidcConfigured } from '$lib/server/auth';
import { pingDatabase } from '$lib/server/db';
import {
	getLocalOnnxConfig,
	isLlmConfigured,
	resolveFallbackModel
} from '$lib/server/translator';

export const GET: RequestHandler = async () => {
	const dbStatus = await pingDatabase();
	const ok = dbStatus !== 'error';
	const localOnnx = getLocalOnnxConfig();
	const llmModel = isLlmConfigured()
		? process.env.LLM_MODEL?.trim() || 'Infomaniak-AI/Apertus-1.5-70B-Instruct'
		: null;
	const llmFallbackModel = isLlmConfigured()
		? resolveFallbackModel(process.env.LLM_API_URL?.trim() || '', llmModel || '')
		: null;

	return json(
		{
			ok,
			service: 'bebbisch',
			version: pkg.version,
			database: dbStatus,
			localOnnxConfigured: localOnnx.enabled,
			localOnnxModel: localOnnx.modelId,
			localOnnxArch: localOnnx.arch,
			llmConfigured: isLlmConfigured(),
			llmModel,
			llmFallbackModel,
			oidcConfigured: isOidcConfigured(),
			timestamp: new Date().toISOString()
		},
		{ status: ok ? 200 : 503 }
	);
};
