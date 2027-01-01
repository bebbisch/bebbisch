import { getRawTrainingCorpusStats, recordModelTrainingCheckpoint } from './db';
import { getLocalOnnxConfig } from './translator';
import { computeTrainingReadiness, type TrainingReadinessReport } from '$lib/shared/trainingReadiness';

export async function getTrainingReadiness(): Promise<TrainingReadinessReport> {
	const [raw, onnx] = await Promise.all([
		getRawTrainingCorpusStats(),
		Promise.resolve(getLocalOnnxConfig())
	]);
	return computeTrainingReadiness({
		...raw,
		activeModelId: onnx.modelId ?? (process.env.LLM_MODEL?.trim() || null)
	});
}

export async function markTrainingCompleted(modelLabel?: string): Promise<TrainingReadinessReport> {
	const current = await getRawTrainingCorpusStats();
	const report = computeTrainingReadiness({
		...current,
		activeModelId: getLocalOnnxConfig().modelId
	});
	await recordModelTrainingCheckpoint(report.totalApprovedPoints, modelLabel);
	return getTrainingReadiness();
}
