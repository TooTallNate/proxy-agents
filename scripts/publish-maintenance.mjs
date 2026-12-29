// Publishes the packages of a maintenance branch to npm.
//
// Releases from a maintenance branch must not move the "latest" dist-tag,
// which belongs to the releases from `main`. So each package version that is
// not on npm yet is published with a `maintenance-<major>` dist-tag instead
// (e.g. `maintenance-7` for https-proxy-agent 7.x).
//
// For the same reason, the `<name>@<version>` git tag and GitHub release are
// created here with `--latest=false`, instead of by changesets/action, which
// would mark each release as the repository's "latest" release.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const packagesDir = new URL('../packages/', import.meta.url).pathname;
const run = (cmd, args, opts) =>
	execFileSync(cmd, args, { encoding: 'utf8', ...opts });

for (const dir of readdirSync(packagesDir)) {
	const cwd = join(packagesDir, dir);
	let pkg;
	try {
		pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
	} catch {
		continue;
	}
	if (pkg.private) continue;

	const id = `${pkg.name}@${pkg.version}`;
	if (isPublished(id)) {
		console.log(`${id} is already published`);
		// In case an earlier run failed after publishing
		createRelease(id, cwd, pkg.version);
		continue;
	}

	const tag = `maintenance-${pkg.version.split('.')[0]}`;
	// `pnpm pack` replaces `workspace:` versions with real ones
	const dest = mkdtempSync(join(tmpdir(), 'pack-'));
	run('pnpm', ['pack', '--pack-destination', dest], {
		cwd,
		stdio: 'inherit',
	});
	const [tarball] = readdirSync(dest).filter((f) => f.endsWith('.tgz'));
	run(
		'npm',
		[
			'publish',
			join(dest, tarball),
			'--provenance',
			'--access',
			'public',
			'--tag',
			tag,
		],
		{ stdio: 'inherit' }
	);
	createRelease(id, cwd, pkg.version);
	// Same format as `changeset publish`, which changesets/action looks for
	// to set its `published` outputs
	console.log(`New tag: ${id}`);
}

// Creates the git tag and the GitHub release for `id`, unless they exist
function createRelease(id, cwd, version) {
	if (
		!run('git', ['ls-remote', '--tags', 'origin', `refs/tags/${id}`]).trim()
	) {
		run('git', ['tag', '-a', id, '-m', id], { stdio: 'inherit' });
		run('git', ['push', 'origin', `refs/tags/${id}`], { stdio: 'inherit' });
	}
	try {
		run('gh', ['release', 'view', id], { stdio: 'ignore' });
		return;
	} catch {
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
			releaseNotes(cwd, version),
		],
		{ stdio: 'inherit' }
	);
}

// The CHANGELOG.md section for `version`, as written by `changeset version`
function releaseNotes(cwd, version) {
	const changelog = readFileSync(join(cwd, 'CHANGELOG.md'), 'utf8');
	const heading = `\n## ${version}\n`;
	const start = changelog.indexOf(heading);
	if (start === -1) return '';
	const body = changelog.slice(start + heading.length);
	const end = body.indexOf('\n## ');
	return (end === -1 ? body : body.slice(0, end)).trim();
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
