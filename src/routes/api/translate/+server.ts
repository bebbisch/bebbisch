import { modelState } from '$lib/server/localOnnxTranslator';
import { checkRateLimit, resolveClientIp } from '$lib/server/rateLimit';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { translateOnServer, type DialectStyle, type TranslationDirection } from '$lib/server/translator';

export const POST: RequestHandler = async (event) => {
	const { request } = event;
	const rl = checkRateLimit(`translate:${resolveClientIp(event)}`, 300, 60_000);
	if (!rl.allowed) {
		return json(
			{ error: 'Zu viele Übersetzungsanfragen in kurzer Zeit. Bitte kurz warten.' },
			{ status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
		);
	}

	let body: Record<string, unknown>;
	try {
		body = await request.json();
	} catch {
		return json({ error: 'Ungültiges JSON.' }, { status: 400 });
	}

	const text = typeof body.text === 'string' ? body.text.trim() : '';
	const direction: TranslationDirection = body.direction === 'bs-to-de' ? 'bs-to-de' : 'de-to-bs';
	const style: DialectStyle = body.style === 'traditional' ? 'traditional' : 'modern';

	if (!text) {
		return json({ error: 'Bitte gib einen Text zum Übersetzen ein.' }, { status: 400 });
	}
	if (text.length > 2000) {
		return json({ error: 'Text ist zu lang (max. 2000 Zeichen).' }, { status: 400 });
	}

	const start = Date.now(),
		warm = modelState().ready;
	const result = await translateOnServer(text, direction, style, request.signal);
	const duration = Date.now() - start,
		wait = result.waitMs ?? 0;
	if (process.env.TRANSLATION_METRICS === 'true')
		console.info(
			JSON.stringify({
				event: 'translate',
				source: result.source,
				model: result.modelName ?? null,
				warm,
				length: text.length < 40 ? 'short' : text.length < 200 ? 'medium' : 'long',
				fallback: result.source === 'glossary-fallback',
				duration,
				wait
			})
		);
	return json(result, {
		headers: { 'Cache-Control': 'no-store', 'Server-Timing': 'total;dur=' + duration + ', queue;dur=' + wait }
	});
};
