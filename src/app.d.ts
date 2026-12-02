// See https://svelte.dev/docs/kit/types#app.d.ts
export interface SessionUser {
	sub: string;
	name: string;
	email: string;
	isModerator: boolean;
}

declare global {
	namespace App {
		interface Locals {
			user: SessionUser | null;
		}
	}
}

export {};
