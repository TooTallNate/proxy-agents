// Publishes https-proxy-agent from the `maint/https-proxy-agent-5`
// maintenance branch.
//
// Releases from a maintenance branch must not move the "latest" dist-tag,
// which belongs to the releases from `main`. So a version that is not on npm
// yet is published with the `maintenance-<major>` dist-tag instead (e.g.
// `maintenance-5`). Then the `https-proxy-agent@<version>` git tag and GitHub
// release are created, in the same format as the releases from `main`.
'use strict';

const { execFileSync } = require('child_process');
const pkg = require('../package.json');

const run = (cmd, args, opts) =>
	execFileSync(cmd, args, Object.assign({ encoding: 'utf8' }, opts));

const id = `${pkg.name}@${pkg.version}`;
const tag = `maintenance-${pkg.version.split('.')[0]}`;

if (isPublished(id)) {
	console.log(`${id} is already published`);
	process.exit(0);
}

run('npm', ['publish', '--provenance', '--access', 'public', '--tag', tag], {
	stdio: 'inherit'
});

run('git', ['tag', id], { stdio: 'inherit' });
run('git', ['push', 'origin', id], { stdio: 'inherit' });
run(
	'gh',
	[
		'release',
		'create',
		id,
		'--title',
		id,
		'--notes',
		releaseNotes(pkg.version)
	],
	{ stdio: 'inherit' }
);

function isPublished(id) {
	try {
		return Boolean(
			run('npm', ['view', id, 'version', '--json'], {
				stdio: ['ignore', 'pipe', 'pipe']
			}).trim()
		);
	} catch (err) {
		if (/\bE404\b/.test(`${err.stdout}${err.stderr}`)) return false;
		throw err;
	}
}

// The CHANGELOG.md section for `version`, as written by `changeset version`
function releaseNotes(version) {
	const changelog = require('fs').readFileSync(
		require('path').join(__dirname, '../CHANGELOG.md'),
		'utf8'
	);
	const start = changelog.indexOf(`\n## ${version}\n`);
	if (start === -1) return '';
	const body = changelog.slice(start + `\n## ${version}\n`.length);
	const end = body.indexOf('\n## ');
	return (end === -1 ? body : body.slice(0, end)).trim();
}
