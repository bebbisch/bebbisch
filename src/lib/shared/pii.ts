export interface PiiCheckResult {
	ok: boolean;
	reasons: string[];
}

const MAX_CONTRIBUTION_LENGTH = 240;

const PII_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
	{
		pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
		reason: 'E-Mail-Adresse erkannt'
	},
	{
		pattern: /\bCH\d{2}[\s-]?(?:\d{4}[\s-]?){4}\d\b/i,
		reason: 'Schweizer IBAN erkannt'
	},
	{
		pattern: /\b756[.\s-]?\d{4}[.\s-]?\d{4}[.\s-]?\d{2}\b/,
		reason: 'AHV-Nummer erkannt'
	},
	{
		pattern: /(?:\+41|0041|\b0(?:7[5-9]|[1-6]\d))[\s./-]?\d{3}[\s./-]?\d{2}[\s./-]?\d{2}\b/,
		reason: 'Telefonnummer erkannt'
	},
	{
		pattern: /\b(?:\d[ -]*?){13,16}\b/,
		reason: 'Mögliche Kreditkarten- oder Kontonummer erkannt'
	},
	{
		pattern: /https?:\/\/\S+[?&](?:token|key|auth|sig|password|secret)=/i,
		reason: 'URL mit Zugangsdaten/Token erkannt'
	}
];

export function checkForSensitiveData(...texts: Array<string | undefined | null>): PiiCheckResult {
	const reasons = new Set<string>();

	for (const raw of texts) {
		const text = raw?.trim();
		if (!text) continue;

		if (text.length > MAX_CONTRIBUTION_LENGTH) {
			reasons.add(
				`Text ist zu lang (max. ${MAX_CONTRIBUTION_LENGTH} Zeichen – bitte nur einzelne Sätze oder Wendungen einreichen, keine ganzen E-Mails)`
			);
		}

		for (const { pattern, reason } of PII_PATTERNS) {
			if (pattern.test(text)) {
				reasons.add(reason);
			}
		}
	}

	return {
		ok: reasons.size === 0,
		reasons: [...reasons]
	};
}
