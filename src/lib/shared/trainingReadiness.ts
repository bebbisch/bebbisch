export type TrainingReadinessStatus = 'collecting' | 'approaching' | 'recommended' | 'overdue';

export interface TrainingReadinessInput {
	approvedWords: number;
	approvedPhrases: number;
	approvedAiCorrections: number;
	releasedSentences: number;
	inReviewSentences: number;
	pendingModerationTotal: number;
	lastTrainedAt: string | null;
	lastTrainedLabel: string | null;
	baselinePoints: number;
	activeModelId: string | null;
}

export interface TrainingReadinessReport extends TrainingReadinessInput {
	totalApprovedItems: number;
	totalApprovedPoints: number;
	newPointsSinceBaseline: number;
	targetPoints: number;
	remainingPoints: number;
	progressPercent: number;
	rawPercent: number;
	estimatedSentencesNeeded: number;
	estimatedCorrectionsNeeded: number;
	status: TrainingReadinessStatus;
	statusLabel: string;
	summary: string;
	moderationHint: string;
}

export const TRAINING_TARGET_POINTS = 100;

export const TRAINING_WEIGHTS = {
	word: 1.0,
	phrase: 2.0,
	releasedSentence: 2.5,
	aiCorrection: 3.0
} as const;

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

/**
 * Pure deterministic calculator for when the next Bebbisch-MT model training run
 * (ByT5 / Qwen3-0.6B) becomes worthwhile or due based on verified, training-approved deltas.
 */
export function computeTrainingReadiness(
	input: TrainingReadinessInput,
	targetPoints = TRAINING_TARGET_POINTS
): TrainingReadinessReport {
	const safeTarget = Math.max(10, targetPoints);
	const totalApprovedItems =
		input.approvedWords + input.approvedPhrases + input.approvedAiCorrections + input.releasedSentences;

	const totalApprovedPoints = round1(
		input.approvedWords * TRAINING_WEIGHTS.word +
			input.approvedPhrases * TRAINING_WEIGHTS.phrase +
			input.releasedSentences * TRAINING_WEIGHTS.releasedSentence +
			input.approvedAiCorrections * TRAINING_WEIGHTS.aiCorrection
	);

	// If baselinePoints exceeds current points (e.g. entries were deleted), clamp cleanly to 0
	const newPointsSinceBaseline = round1(Math.max(0, totalApprovedPoints - Math.max(0, input.baselinePoints)));
	const remainingPoints = round1(Math.max(0, safeTarget - newPointsSinceBaseline));
	const rawPercent = Math.round((newPointsSinceBaseline / safeTarget) * 100);
	const progressPercent = Math.min(100, Math.max(0, rawPercent));

	const estimatedSentencesNeeded = Math.ceil(remainingPoints / TRAINING_WEIGHTS.phrase);
	const estimatedCorrectionsNeeded = Math.ceil(remainingPoints / TRAINING_WEIGHTS.aiCorrection);

	let status: TrainingReadinessStatus;
	let statusLabel: string;
	let summary: string;

	if (newPointsSinceBaseline >= safeTarget * 1.6) {
		status = 'overdue';
		statusLabel = 'Training fällig';
		summary = `Grosser Zuwachs an geprüften Sprachdaten (${newPointsSinceBaseline} / ${safeTarget} Punkte) – ein neues Modell-Training lohnt sich deutlich.`;
	} else if (
		newPointsSinceBaseline >= safeTarget ||
		(input.approvedAiCorrections >= 20 && newPointsSinceBaseline >= safeTarget * 0.75 && input.baselinePoints === 0)
	) {
		status = 'recommended';
		statusLabel = 'Training sinnvoll';
		summary = `Zielwert erreicht (${newPointsSinceBaseline} / ${safeTarget} Punkte) – genügend neue verifizierte Beispiele für das nächste Modell-Training.`;
	} else if (newPointsSinceBaseline >= safeTarget * 0.4) {
		status = 'approaching';
		statusLabel = 'Lohnt sich bald';
		summary = `Guter Fortschritt (${progressPercent} %) – noch ca. ${estimatedSentencesNeeded} geprüfte Sätze (oder ${estimatedCorrectionsNeeded} KI-Korrekturen) bis zum nächsten Trainingslauf.`;
	} else {
		status = 'collecting';
		statusLabel = 'Daten sammeln';
		summary = `Noch ca. ${estimatedSentencesNeeded} neue verifizierte Sätze (oder ${estimatedCorrectionsNeeded} KI-Korrekturen), bis sich ein neues Modell-Training spürbar lohnt.`;
	}

	const waitingTotal = input.pendingModerationTotal + input.inReviewSentences;
	const moderationHint =
		waitingTotal > 0
			? `${waitingTotal} ${waitingTotal === 1 ? 'Beitrag wartet' : 'Beiträge warten'} noch auf Moderation – nach Freigabe zählen sie für das nächste Training.`
			: '';

	return {
		...input,
		totalApprovedItems,
		totalApprovedPoints,
		newPointsSinceBaseline,
		targetPoints: safeTarget,
		remainingPoints,
		progressPercent,
		rawPercent,
		estimatedSentencesNeeded,
		estimatedCorrectionsNeeded,
		status,
		statusLabel,
		summary,
		moderationHint
	};
}
