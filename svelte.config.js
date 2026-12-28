import adapter from '@sveltejs/adapter-node';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		...(process.env.BUILD_ID ? { version: { name: process.env.BUILD_ID } } : {}),
		adapter: adapter({
			out: 'build',
			precompress: false
		})
	}
};

export default config;
