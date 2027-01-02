import { join } from 'path';
import { pathToFileURL } from 'url';
import { mkdtemp, readFile, rename, rm, utimes, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { getUri } from '../src';
import { toBuffer } from './util';

describe('get-uri', () => {
	describe('"file:" protocol', () => {
		it('should work for local files', async () => {
			const actual = await readFile(__filename, 'utf8');
			const uri = pathToFileURL(__filename);
			const stream = await getUri(uri);
			const buf = await toBuffer(stream);
			expect(buf.toString()).toEqual(actual);
		});

		it('should work for files with special characters in name', async () => {
			const file = join(__dirname, 'file with special chars!');
			const actual = await readFile(file, 'utf8');
			const uri = pathToFileURL(file);
			const stream = await getUri(uri);
			const buf = await toBuffer(stream);
			expect(buf.toString()).toEqual(actual);
		});

		it('should return ENOTFOUND for bad filenames', async () => {
			const uri = pathToFileURL(`${__filename}does-not-exist`);
			await expect(getUri(uri)).rejects.toHaveProperty(
				'code',
				'ENOTFOUND'
			);
		});

		it('should read a replacement file with the same modification time', async () => {
			const dir = await mkdtemp(join(tmpdir(), 'get-uri-cache-'));
			try {
				const file = join(dir, 'resource.txt');
				const replacement = join(dir, 'replacement.txt');
				const uri = pathToFileURL(file);
				const mtime = new Date('2020-01-01T00:00:00Z');
				await writeFile(file, 'old');
				await utimes(file, mtime, mtime);
				const cache = await getUri(uri);
				expect((await toBuffer(cache)).toString()).toBe('old');

				// Deploy a different file without changing the visible timestamp
				// or length, as can happen when copying preserved metadata.
				await writeFile(replacement, 'new');
				await utimes(replacement, mtime, mtime);
				await rename(replacement, file);

				const updated = await getUri(uri, { cache });
				expect((await toBuffer(updated)).toString()).toBe('new');
				await expect(
					getUri(uri, { cache: updated })
				).rejects.toHaveProperty('code', 'ENOTMODIFIED');
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		});

		it('should read a resized file with the same modification time', async () => {
			const dir = await mkdtemp(join(tmpdir(), 'get-uri-cache-'));
			try {
				const file = join(dir, 'resource.txt');
				const uri = pathToFileURL(file);
				const mtime = new Date('2020-01-01T00:00:00Z');
				await writeFile(file, 'old');
				await utimes(file, mtime, mtime);
				const cache = await getUri(uri);
				await toBuffer(cache);

				await writeFile(file, 'longer');
				await utimes(file, mtime, mtime);
				expect(
					(await toBuffer(await getUri(uri, { cache }))).toString()
				).toBe('longer');
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		});

		it('should return ENOTMODIFIED for the same URI with `cache`', async () => {
			const uri = pathToFileURL(__filename);
			const cache = await getUri(uri);
			// Consume the stream so the file descriptor gets closed
			await toBuffer(cache);
			await expect(getUri(uri, { cache })).rejects.toHaveProperty(
				'code',
				'ENOTMODIFIED'
			);
		});
	});
});
