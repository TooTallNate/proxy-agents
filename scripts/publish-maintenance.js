// Publishes https-proxy-agent from the `maint/https-proxy-agent-5`
// maintenance branch.
//
// Releases from a maintenance branch must not move the "latest" dist-tag,
// which belongs to the releases from `main`. So a version that is not on npm
// yet is published with the `maintenance-<major>` dist-tag instead (e.g.
// `maintenance-5`). Then the `https-proxy-agent@<version>` git tag and GitHub
// release are created, in the same format as the releases from `main`, but
// without marking the release as the repository's "latest" release.
'use strict';

const { execFileSync } = require('child_process');
const pkg = require('../package.json');

const run = (cmd, args, opts) =>
	execFileSync(cmd, args, Object.assign({ encoding: 'utf8' }, opts));

const id = `${pkg.name}@${pkg.version}`;
const tag = `maintenance-${pkg.version.split('.')[0]}`;

if (!isPublished(id)) {
	run(
		'npm',
		['publish', '--provenance', '--access', 'public', '--tag', tag],
		{
			stdio: 'inherit',
		}
	);
	createRelease();
} else if (releaseNotes(pkg.version)) {
	// In case an earlier run failed after publishing. (Versions from before
	// this branch had changesets, like 5.0.1, have no CHANGELOG.md entry.)
	console.log(`${id} is already published`);
	createRelease();
} else {
	console.log(`${id} is already published`);
}

// Creates the git tag and the GitHub release, unless they exist. The release
// is not marked as the repository's "latest" release, which belongs to the
// releases from `main`.
function createRelease() {
	if (
		!run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${id}`]).trim()
	) {
		run('git', ['tag', '-a', id, '-m', id], { stdio: 'inherit' });
		run('git', ['push', 'origin', `refs/tags/${id}`], { stdio: 'inherit' });
	}
	try {
		run('gh', ['release', 'view', id], { stdio: 'ignore' });
		return;
	} catch (err) {
		// No release yet
	}
	run(
		'gh',
		[
			'release',
			'create',
			id,
			'--verify-tag',
			'--latest=false',
			'--title',
			id,
			'--notes',
			releaseNotes(pkg.version),
		],
		{ stdio: 'inherit' }
	);
}

function isPublished(id) {
	try {
		return Boolean(
			run('npm', ['view', id, 'version', '--json'], {
				stdio: ['ignore', 'pipe', 'pipe'],
			}).trim()
		);
	} catch (err) {
		if (/\bE404\b/.test(`${err.stdout}${err.stderr}`)) return false;
		throw err;
	}
}

// The CHANGELOG.md section for `version`, as written by `changeset version`
function releaseNotes(version) {
	let changelog;
	try {
		changelog = require('fs').readFileSync(
			require('path').join(__dirname, '../CHANGELOG.md'),
			'utf8'
		);
	} catch (err) {
		return '';
	}
	const start = changelog.indexOf(`\n## ${version}\n`);
	if (start === -1) return '';
	const body = changelog.slice(start + `\n## ${version}\n`.length);
	const end = body.indexOf('\n## ');
	return (end === -1 ? body : body.slice(0, end)).trim();
}
