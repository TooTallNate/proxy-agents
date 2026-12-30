// @ts-expect-error no `@types/st`
import st from 'st';
import path from 'path';
import http from 'http';
import { listen } from 'async-listen';
import { readFile } from 'fs/promises';
import { getUri } from '../src';
import { toBuffer } from './util';

describe('get-uri', () => {
	describe('"http:" protocol', () => {
		let port: number;
		let server: http.Server;

		beforeAll(async () => {
			// setup target HTTP server
			server = http.createServer(st(__dirname));
			await listen(server);
			// @ts-expect-error `port` definitely exists
			port = server.address().port;
		});

		afterAll(() => {
			server.close();
		});

		it('should work for HTTP endpoints', async () => {
			const actual = await readFile(__filename, 'utf8');
			const stream = await getUri(
				`http://127.0.0.1:${port}/${path.basename(__filename)}`
			);
			const buf = await toBuffer(stream);
			expect(buf.toString()).toEqual(actual);
		});

		it('should return ENOTFOUND for bad filenames', async () => {
			await expect(
				getUri(`http://127.0.0.1:${port}/does-not-exist`)
			).rejects.toHaveProperty('code', 'ENOTFOUND');
		});

		it('should return ENOTMODIFIED for the same URI with `cache`', async () => {
			const cache = await getUri(
				`http://127.0.0.1:${port}/${path.basename(__filename)}`
			);
			await expect(
				getUri(
					`http://127.0.0.1:${port}/${path.basename(__filename)}`,
					{
						cache,
					}
				)
			).rejects.toHaveProperty('code', 'ENOTMODIFIED');
		});
	});

	describe('cached redirects', () => {
		let port: number;
		let server: http.Server;
		let seen: [string | undefined, string | undefined][] = [];

		beforeAll(async () => {
			server = http.createServer((req, res) => {
				seen.push([req.url, req.headers['if-none-match']]);
				if (req.url === '/old') {
					res.writeHead(301, {
						location: '/new',
						'cache-control': 'max-age=3600',
						etag: '"old"',
					});
				} else {
					res.writeHead(
						req.headers['if-none-match'] === '"new"' ? 304 : 200,
						{ etag: '"new"' }
					);
				}
				res.end();
			});
			await listen(server);
			// @ts-expect-error `port` definitely exists
			port = server.address().port;
		});

		afterAll(() => {
			server.close();
		});

		it('should request a fresh cached redirect again, without its etag', async () => {
			const cache = await getUri(`http://127.0.0.1:${port}/old`);
			await toBuffer(cache);
			seen = [];
			await expect(
				getUri(`http://127.0.0.1:${port}/old`, { cache })
			).rejects.toHaveProperty('code', 'ENOTMODIFIED');
			expect(seen).toEqual([
				['/old', undefined],
				['/new', '"new"'],
			]);
		});
	});
});
