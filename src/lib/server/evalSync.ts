import fs from 'node:fs/promises';
import path from 'node:path';
import type { EntryRow } from './db/schema';

export interface GoldenEvalRecord {
	id: string;
	de: string;
	bs_modern: string;
	bs_traditional: string;
	variants?: {
		bs_modern?: string[];
		bs_traditional?: string[];
	};
	category: string;
	focus: string;
	reviewed: boolean;
	source: string;
}

function normalizeDeKey(text: string): string {
	return text
		.toLowerCase()
		.replace(/[.,!?;:"'„“‚‘()[\]«»]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
}

export function resolveGoldenEvalPath(): string {
	const custom = process.env.EVAL_REGRESSION_PATH?.trim();
	if (custom) return path.resolve(custom);
	return path.resolve(process.cwd(), 'data/eval/de-bs-regressions.jsonl');
}

export function toGoldenEvalRecord(entry: EntryRow): GoldenEvalRecord {
	const isAiCorrection = entry.grammarTags.includes('ki-korrektur');
	return {
		id: entry.slug,
		de: entry.de.trim(),
		bs_modern: entry.bsModern.trim(),
		bs_traditional: entry.bsTraditional.trim(),
		variants: {
			bs_modern: entry.variantsModern ?? [],
			bs_traditional: entry.variantsTraditional ?? []
		},
		category: isAiCorrection ? 'ki-korrektur' : entry.entryType === 'phrase' ? 'community-phrase' : 'community-word',
		focus: entry.notes?.trim() || (isAiCorrection ? 'Geprüfte Korrektur einer KI-Übersetzung' : 'Geprüfter Community-Eintrag'),
		reviewed: entry.status === 'verified',
		source: entry.sourceName || 'Bebbisch.ch Community'
	};
}

/**
 * Upserts a verified entry into the regression DE->BS evaluation JSONL file when writable.
 * Fails gracefully on read-only filesystems (e.g. immutable container layers), where
 * maintainers can sync via `/api/export?format=eval-jsonl&status=verified`.
 */
export async function appendEntryToGoldenEval(
	entry: EntryRow,
	targetPath = resolveGoldenEvalPath()
): Promise<{ synced: boolean; action: 'added' | 'updated' | 'skipped'; path: string; reason?: string }> {
	if (!entry.de.trim() || (!entry.bsModern.trim() && !entry.bsTraditional.trim())) {
		return { synced: false, action: 'skipped', path: targetPath, reason: 'Unvollständiger Eintrag' };
	}

	const record = toGoldenEvalRecord(entry);
	const key = normalizeDeKey(record.de);

	try {
		await fs.mkdir(path.dirname(targetPath), { recursive: true });

		let existingLines: string[] = [];
		try {
			const raw = await fs.readFile(targetPath, 'utf8');
			existingLines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
		} catch (err) {
			if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
				throw err;
			}
		}

		const records: GoldenEvalRecord[] = [];
		let matchedIdx = -1;
		for (let i = 0; i < existingLines.length; i++) {
			try {
				const parsed = JSON.parse(existingLines[i]) as GoldenEvalRecord;
				records.push(parsed);
				if (parsed.id === record.id || normalizeDeKey(parsed.de) === key) {
					matchedIdx = records.length - 1;
				}
			} catch {
				// Skip malformed line without crashing
			}
		}

		let action: 'added' | 'updated' = 'added';
		if (matchedIdx >= 0) {
			const prev = records[matchedIdx];
			records[matchedIdx] = {
				...prev,
				bs_modern: record.bs_modern,
				bs_traditional: record.bs_traditional,
				variants: {
					bs_modern: Array.from(
						new Set([...(prev.variants?.bs_modern ?? []), ...(record.variants?.bs_modern ?? [])])
					),
					bs_traditional: Array.from(
						new Set([
							...(prev.variants?.bs_traditional ?? []),
							...(record.variants?.bs_traditional ?? [])
						])
					)
				},
				reviewed: true
			};
			action = 'updated';
		} else {
			records.push(record);
		}

		const serialized = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
		await fs.writeFile(targetPath, serialized, 'utf8');
		return { synced: true, action, path: targetPath };
	} catch (err) {
		const reason = err instanceof Error ? err.message : 'Dateisystem nicht beschreibbar';
		console.warn(`[bebbisch] Konnte Testsatz-Sammlung (${targetPath}) nicht schreiben:`, reason);
		return { synced: false, action: 'skipped', path: targetPath, reason };
	}
}
