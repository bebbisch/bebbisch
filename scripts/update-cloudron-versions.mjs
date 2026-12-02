#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const version = process.argv[2]?.replace(/^v/, '');
const image = process.argv[3];
const changelog = process.argv[4] || `* Release ${version}`;

if (!version || !image) {
	console.error('Usage: node scripts/update-cloudron-versions.mjs <version> <dockerImage> [changelog]');
	process.exit(1);
}

const root = process.cwd();
const manifestPath = path.join(root, 'CloudronManifest.json');
const versionsPath = path.join(root, 'CloudronVersions.json');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.version = version;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

let catalog = { stable: true, versions: {} };
if (fs.existsSync(versionsPath)) {
	catalog = JSON.parse(fs.readFileSync(versionsPath, 'utf8'));
}

const now = new Date().toUTCString();
catalog.versions[version] = {
	manifest: {
		...manifest,
		changelog,
		dockerImage: image
	},
	creationDate: now,
	ts: now,
	publishState: 'published'
};

fs.writeFileSync(versionsPath, JSON.stringify(catalog, null, 2) + '\n');
console.log(`Updated CloudronManifest.json and CloudronVersions.json for v${version} (${image})`);
