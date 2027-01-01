import { version as buildVersion } from '$app/environment';
import { modelState } from '$lib/server/localOnnxTranslator';
import { SEED_VERSION } from '$lib/server/db';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import pkg from '../../../../package.json';
import { isOidcConfigured } from '$lib/server/auth';
import { pingDatabase } from '$lib/server/db';
import { getTrainingReadiness } from '$lib/server/trainingReadiness';
import { getLocalOnnxConfig, isLlmConfigured, resolveFallbackModel } from '$lib/server/translator';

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
	const readiness = ok ? await getTrainingReadiness().catch(() => null) : null;

	return json(
		{
			ok,
			service: 'bebbisch',
			version: pkg.version,
			gitRevision: process.env.GIT_SHA ?? null,
			buildId: buildVersion,
			dictionaryVersion: SEED_VERSION,
			localOnnxRevision: process.env.LOCAL_ONNX_REVISION ?? null,
			localOnnxState: modelState(),
			database: dbStatus,
			localOnnxConfigured: localOnnx.enabled,
			localOnnxModel: localOnnx.modelId,
			localOnnxArch: localOnnx.arch,
			llmConfigured: isLlmConfigured(),
			llmModel,
			llmFallbackModel,
			oidcConfigured: isOidcConfigured(),
			trainingReadiness: readiness
				? {
						status: readiness.status,
						statusLabel: readiness.statusLabel,
						progressPercent: readiness.progressPercent,
						newPointsSinceBaseline: readiness.newPointsSinceBaseline,
						targetPoints: readiness.targetPoints,
						lastTrainedAt: readiness.lastTrainedAt,
						lastTrainedLabel: readiness.lastTrainedLabel
					}
				: null,
			timestamp: new Date().toISOString()
		},
		{ status: ok ? 200 : 503 }
	);
};
