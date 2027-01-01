export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

interface Bucket {
	timestamps: number[];
	expiresAt: number;
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();

function pruneExpired(now: number): void {
	if (buckets.size < MAX_BUCKETS) return;
	for (const [key, bucket] of buckets) {
		if (bucket.expiresAt <= now) {
			buckets.delete(key);
		}
	}
	if (buckets.size >= MAX_BUCKETS) {
		const oldestKey = buckets.keys().next().value;
		if (oldestKey !== undefined) buckets.delete(oldestKey);
	}
}

/**
 * Memory-bounded sliding-window rate limiter for public endpoints.
 */
export function checkRateLimit(
	key: string,
	maxRequests: number,
	windowMs = 60_000,
	now = Date.now()
): RateLimitResult {
	pruneExpired(now);
	const cutoff = now - windowMs;
	const existing = buckets.get(key);
	const active = existing ? existing.timestamps.filter((t) => t > cutoff) : [];

	if (active.length >= maxRequests) {
		const oldest = active[0] ?? now;
		const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
		buckets.set(key, { timestamps: active, expiresAt: now + windowMs });
		return {
			allowed: false,
			remaining: 0,
			retryAfterSeconds
		};
	}

	active.push(now);
	buckets.set(key, { timestamps: active, expiresAt: now + windowMs });
	return {
		allowed: true,
		remaining: Math.max(0, maxRequests - active.length),
		retryAfterSeconds: 0
	};
}

export function resetRateLimitsForTest(): void {
	buckets.clear();
}

export function resolveClientIp(event: { getClientAddress: () => string }): string {
	try {
		return event.getClientAddress() || 'unknown';
	} catch {
		return 'unknown';
	}
}
