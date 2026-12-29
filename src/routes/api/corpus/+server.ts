import { json } from '@sveltejs/kit';
import { exportPairs } from '$lib/server/sentences';

export async function GET() {
	const rows = await exportPairs();
	return rows
		? json(rows, {
				headers: {
					'cache-control': 'no-store',
					'content-disposition': 'attachment; filename="bebbisch-saetze.json"'
				}
			})
		: json({ error: 'Datenbank nicht verfügbar.' }, { status: 503 });
}
