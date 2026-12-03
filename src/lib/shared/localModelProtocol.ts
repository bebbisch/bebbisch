import type { DialectStyle } from './dialectCheck.ts';
import { COMPACT_SFT_SYSTEM_PROMPT, formatCompactUserPrompt } from './trainingData.ts';

export type LocalModelArch = 'byt5' | 'causal-sft' | 'causal-generic';

/**
 * Resolves the inference architecture for a local ONNX model (both Server CPU and Browser WebGPU/WASM):
 *   - 'byt5':           Byte-level / Seq2Seq encoder-decoder using <de2bs_mod> / <de2bs_trad> / <bs2de> prefixes
 *   - 'causal-sft':     Fine-tuned compact edge SLM (e.g. Qwen3-0.6B SFT+GRPO) using short [DE→BS:mod] prompts
 *   - 'causal-generic': Un-finetuned generic SLM (e.g. Qwen2.5-0.5B-Instruct) needing few-shot glossary context
 */
export function inferLocalModelArch(modelId: string, explicitArch?: string | null): LocalModelArch {
	const raw = (explicitArch ?? '').trim().toLowerCase();
	if (raw === 'byt5' || raw === 'seq2seq' || raw === 't5' || raw === 'marian') {
		return 'byt5';
	}
	if (raw === 'causal-sft' || raw === 'causal' || raw === 'sft' || raw === 'qwen3-sft') {
		return 'causal-sft';
	}
	if (raw === 'causal-generic' || raw === 'generic') {
		return 'causal-generic';
	}

	const id = modelId.trim().toLowerCase();
	if (/(?:byt5|mt5|t5-|marian|opus-mt|nllb)/.test(id)) {
		return 'byt5';
	}
	if (/bebbisch/.test(id)) {
		return 'causal-sft';
	}
	return 'causal-generic';
}

/**
 * Formats input for ByT5 / Seq2Seq models matching scripts/build-training-corpus.mjs and ml/train_byt5.py.
 */
export function formatByT5Input(
	text: string,
	direction: 'de-to-bs' | 'bs-to-de',
	style: DialectStyle
): string {
	const clean = text.trim();
	if (direction === 'bs-to-de') {
		return `<bs2de> ${clean}`;
	}
	return style === 'traditional' ? `<de2bs_trad> ${clean}` : `<de2bs_mod> ${clean}`;
}

/**
 * Builds compact chat messages for fine-tuned Qwen3-0.6B / LFM2.5 edge models
 * matching ml/train_qwen3_grpo.py.
 */
export function buildCausalSftMessages(
	text: string,
	direction: 'de-to-bs' | 'bs-to-de',
	style: DialectStyle
): Array<{ role: 'system' | 'user'; content: string }> {
	return [
		{ role: 'system', content: COMPACT_SFT_SYSTEM_PROMPT },
		{ role: 'user', content: formatCompactUserPrompt(text.trim(), direction, style) }
	];
}

/**
 * Splits multi-sentence text into clean sentence chunks while preserving Swiss ordinals
 * (e.g. «14. Joorhundert», «3. Mai») and common abbreviations («z.B.», «ca.», «dr.»).
 * Keeps ByT5 byte sequences short and fast on CPU/WebGPU.
 */
export function splitSentencesForModel(text: string): string[] {
	const trimmed = text.trim();
	if (!trimmed) return [];
	if (trimmed.length <= 140 && !/[.!?]\s+\S/.test(trimmed)) {
		return [trimmed];
	}

	const DOT = '\u0007';
	const protectedText = trimmed
		.replace(/\b(z\.B|u\.a|d\.h|ca|vgl|bzw|usw|nr|st|dr)\./gi, `$1${DOT}`)
		.replace(
			/\b(\d{1,4})\.\s+(?=(?:Joorhundert|Johrhundert|Jahrhundert|Januar|Februar|März|April|Mai|Juni|Juli|August|Septämber|September|Oktober|Novämber|November|Dezämber|Dezember|Platz|Rang|Stock|Uhr)\b)/gi,
			`$1${DOT} `
		);

	const parts = protectedText
		.split(/(?<=[.!?])\s+(?=[\p{L}0-9«„"(])/u)
		.map((s) => s.replaceAll(DOT, '.').trim())
		.filter(Boolean);

	return parts.length > 0 ? parts : [trimmed];
}

/**
 * Cleans model output from accidental <think> blocks, markdown fences, or label chatter.
 */
export function cleanModelTranslation(raw: string): string {
	let out = raw
		.replace(/<think>[\s\S]*?<\/think>/gi, '')
		.replace(/^```(?:\w+)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();

	out = out.replace(
		/^(?:übersetzung|translation|baseldütsch|baseldytsch|hochdeutsch)\s*:\s*/i,
		''
	);

	// Strip matching outer quotes if the model wrapped a single translation line in quotes
	if (
		out.length >= 2 &&
		((out.startsWith('"') && out.endsWith('"')) ||
			(out.startsWith('«') && out.endsWith('»')) ||
			(out.startsWith('„') && out.endsWith('“')))
	) {
		out = out.slice(1, -1).trim();
	}

	// Keep first non-empty line if a small causal model emitted trailing commentary on a second line
	if (out.includes('\n')) {
		const firstLine = out
			.split(/\r?\n/)
			.map((l) => l.trim())
			.find(Boolean);
		if (firstLine) out = firstLine;
	}

	return out.trim();
}
