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
		if (/(?:qwen|lfm|smol|llama|gemma|causal)/.test(id)) {
			return 'causal-sft';
		}
		return 'byt5';
	}
	return 'causal-generic';
}

const BYT5_PAD_ID = 0;
const BYT5_EOS_ID = 1;
const BYT5_OFFSET = 3; // 0=<pad>, 1=</s>, 2=<unk>, 3..258 = UTF-8 bytes 0..255
const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

/**
 * Encodes text into ByT5 token IDs (100% bit-exact parity with Hugging Face ByT5Tokenizer).
 * Needed because @huggingface/transformers v4 supports T5ForConditionalGeneration ONNX weights
 * natively via AutoModelForSeq2SeqLM, but does not bundle ByT5Tokenizer yet.
 */
export function encodeByT5(
	text: string,
	maxLength = 320
): { inputIds: BigInt64Array; attentionMask: BigInt64Array } {
	const rawBytes = utf8Encoder.encode(text);
	const maxBytes = Math.max(1, maxLength - 1);
	if (rawBytes.length > maxBytes) throw new RangeError('ByT5-Eingabe vor dem Kodieren aufteilen.');
	const len = rawBytes.length;
	const inputIds = new BigInt64Array(len + 1);
	const attentionMask = new BigInt64Array(len + 1);

	for (let i = 0; i < len; i++) {
		inputIds[i] = BigInt(rawBytes[i] + BYT5_OFFSET);
		attentionMask[i] = 1n;
	}
	inputIds[len] = BigInt(BYT5_EOS_ID);
	attentionMask[len] = 1n;

	return { inputIds, attentionMask };
}

/**
 * Decodes ByT5 generated token IDs back to UTF-8 text (skip_special_tokens=true parity).
 */
export function decodeByT5(tokenIds: ArrayLike<number | bigint>): string {
	const bytes: number[] = [];
	for (let i = 0; i < tokenIds.length; i++) {
		const id = Number(tokenIds[i]);
		if (id === BYT5_EOS_ID) {
			break;
		}
		if (id === BYT5_PAD_ID) {
			continue;
		}
		if (id >= BYT5_OFFSET && id <= 255 + BYT5_OFFSET) {
			bytes.push(id - BYT5_OFFSET);
		}
	}
	return utf8Decoder.decode(new Uint8Array(bytes));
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

/**
 * Detects Seq2Seq output collapses (e.g. long sentence collapsing to a single unrelated word like «Bützgi»)
 * or runaway repetition loops.
 */
export function isCollapsedTranslation(source: string, output: string): boolean {
	const src = source.trim();
	const out = output.trim();
	if (!src) return false;
	if (!out) return true;
	if (src.length >= 24 && out.length < Math.floor(src.length * 0.42)) {
		return true;
	}
	if (src.length >= 16 && out.length > Math.ceil(src.length * 2.4)) {
		return true;
	}
	return false;
}

/**
 * Splits a complex sentence containing em-dashes, semicolons, or '&' into shorter clauses
 * for cleaner ByT5 fallback retries when a full sentence collapses.
 */
export function splitClausesForRetry(sentence: string): Array<{ text: string; joiner: string }> {
	const clean = sentence.trim();
	const regex = /(\s+[—–]\s+|;\s+|\s+&\s+)/g;
	const parts: Array<{ text: string; joiner: string }> = [];
	let lastIdx = 0;
	let match: RegExpExecArray | null;
	while ((match = regex.exec(clean)) !== null) {
		const chunk = clean.slice(lastIdx, match.index).trim();
		if (chunk) {
			parts.push({ text: chunk, joiner: match[0] });
		}
		lastIdx = match.index + match[0].length;
	}
	const tail = clean.slice(lastIdx).trim();
	if (tail) {
		parts.push({ text: tail, joiner: '' });
	}
	return parts.length > 1 ? parts : [];
}

const NON_NAME_CAPITALIZED_WORDS = new Set([
	'tag',
	'morgen',
	'abend',
	'nacht',
	'leute',
	'zusammen',
	'alle',
	'freund',
	'freundin',
	'arzt',
	'ärztin',
	'lehrer',
	'lehrerin',
	'chef',
	'chefin',
	'kind',
	'kinder',
	'frau',
	'mann',
	'haus',
	'buch',
	'tram',
	'zug',
	'bus',
	'kaffee',
	'kuchen',
	'käse',
	'brot',
	'wasser',
	'wetter',
	'essen',
	'tisch',
	'tür',
	'park',
	'platz',
	'bahnhof',
	'stadt',
	'name',
	'frage',
	'problem',
	'basel',
	'zürich',
	'bern',
	'riehen',
	'schweiz',
	'deutschland'
]);

const NAME_INTRO_PATTERNS = [
	/(?:^|[\s,;.!?])mein\s+name\s+ist\s+(?:(?:der|die|dr|d)\s+)?([\p{L}-]{3,})/giu,
	/(?:^|[\s,;.!?])ich\s+(?:bin|heisse|heiße)\s+(?:(?:der|die|dr|d)\s+)?([\p{L}-]{3,})/giu,
	/(?:^|[\s,;.!?])das\s+ist\s+(?:(?:der|die|dr|d)\s+)?([\p{L}-]{3,})/giu,
	/(?:^|[\s,;.!?])(?:hallo|sali|hoi|grüezi)(?:,)?\s+([\p{L}-]{3,})/giu
];

function isCapitalizedWord(word: string): boolean {
	if (!word) return false;
	const first = word[0];
	return first === first.toUpperCase() && first !== first.toLowerCase();
}

function lenitionSkeleton(word: string): string {
	return word
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/ph/g, 'f')
		.replace(/th/g, 't')
		.replace(/ck/g, 'k')
		.replace(/gg/g, 'k')
		.replace(/g/g, 'k')
		.replace(/b/g, 'p')
		.replace(/d/g, 't')
		.replace(/v/g, 'f')
		.replace(/y/g, 'i')
		.replace(/(.)\1+/g, '$1');
}

/**
 * Restores person names that byte-level ByT5 accidentally lenited (e.g. "Patrick" -> "Batrigg",
 * "Thomas" -> "Domas", "Peter" -> "Beter") while leaving ordinary Basel nouns (Tram -> Dram) intact.
 */
export function restoreLenitedProperNames(source: string, output: string): string {
	if (!source.trim() || !output.trim()) return output;

	const names: string[] = [];
	const seen = new Set<string>();
	for (const re of NAME_INTRO_PATTERNS) {
		re.lastIndex = 0;
		let match: RegExpExecArray | null;
		while ((match = re.exec(source)) !== null) {
			const candidate = match[1];
			if (!candidate || !isCapitalizedWord(candidate)) continue;
			const lower = candidate.toLowerCase();
			if (NON_NAME_CAPITALIZED_WORDS.has(lower)) continue;
			if (seen.has(lower)) continue;
			seen.add(lower);
			names.push(candidate);
		}
	}

	if (names.length === 0) return output;

	let fixed = output;
	for (const name of names) {
		const exactRe = new RegExp(`(?<![\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu');
		if (exactRe.test(fixed)) continue;

		const targetSkel = lenitionSkeleton(name);
		if (targetSkel.length < 4) continue;

		fixed = fixed.replace(/[\p{L}-]{3,}/gu, (token) => {
			if (lenitionSkeleton(token) === targetSkel) {
				return name;
			}
			return token;
		});
	}

	return fixed;
}

