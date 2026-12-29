// @ts-expect-error no `@types/st`
import st from 'st';
import path from 'path';
import http from 'http';
import https from 'https';
import { listen } from 'async-listen';
import { readFile } from 'fs/promises';
import { readFileSync } from 'fs';
import { getUri } from '../src';
import { toBuffer } from './util';

describe('get-uri', () => {
	describe('http/https redirects', () => {
		let httpServer: http.Server;
		let httpsServer: https.Server;
		let httpPort: number;
		let httpsPort: number;

		beforeAll(async () => {
			httpServer = http.createServer();
			await listen(httpServer);
			// @ts-expect-error `port` is definitely a number
			httpPort = httpServer.address().port;
		});

		beforeAll(async () => {
			httpsServer = https.createServer({
				key: readFileSync(`${__dirname}/server.key`),
				cert: readFileSync(`${__dirname}/server.crt`),
			});
			await listen(httpsServer);
			// @ts-expect-error `port` is definitely a number
			httpsPort = httpsServer.address().port;
		});

		afterAll(() => {
			httpsServer.close();
			httpServer.close();
		});

		it('should handle http -> https redirect', async () => {
			const dest = `https://127.0.0.1:${httpsPort}/${path.basename(
				__filename
			)}`;
			httpsServer.once('request', st(__dirname));
			httpServer.once('request', (_req, res) => {
				res.statusCode = 301;
				res.setHeader('location', dest);
				res.end('Moved');
			});

			const actual = await readFile(__filename, 'utf8');
			const stream = await getUri(
				`http://127.0.0.1:${httpPort}/${path.basename(__filename)}`,
				{ headers: { connection: 'close' }, rejectUnauthorized: false }
			);
			const buf = await toBuffer(stream);
			expect(buf.toString()).toEqual(actual);
		});

		it('should not modify the options object when redirected', async () => {
			httpsServer.once('request', (_req, res) => res.end('secure'));
			httpServer.once('request', (_req, res) => {
				res.statusCode = 301;
				res.setHeader(
					'location',
					`https://127.0.0.1:${httpsPort}/secure`
				);
				res.end('Moved');
			});

			const opts = {
				headers: { connection: 'close' },
				rejectUnauthorized: false,
			};
			const first = await getUri(
				`http://127.0.0.1:${httpPort}/first`,
				opts
			);
			expect((await toBuffer(first)).toString()).toEqual('secure');

			httpServer.once('request', (_req, res) => res.end('plain'));
			const second = await getUri(
				`http://127.0.0.1:${httpPort}/second`,
				opts
			);
			expect((await toBuffer(second)).toString()).toEqual('plain');
			expect(opts).toEqual({
				headers: { connection: 'close' },
				rejectUnauthorized: false,
			});
		});

		it('should handle https -> http redirect', async () => {
			const dest = `http://127.0.0.1:${httpPort}/${path.basename(
				__filename
			)}`;
			httpServer.once('request', st(__dirname));
			httpsServer.once('request', (_req, res) => {
				res.statusCode = 301;
				res.setHeader('location', dest);
				res.end('Moved');
			});

			const actual = await readFile(__filename, 'utf8');
			const stream = await getUri(
				`https://127.0.0.1:${httpsPort}/${path.basename(__filename)}`,
				{ headers: { connection: 'close' }, rejectUnauthorized: false }
			);
			const buf = await toBuffer(stream);
			expect(buf.toString()).toEqual(actual);
		});
	});
	describe('credentials on redirect', () => {
		let serverA: http.Server;
		let serverB: http.Server;
		let portA: number;
		let portB: number;
		let seen: { server: string; headers: http.IncomingHttpHeaders }[];

		function echo(name: string) {
			return (req: http.IncomingMessage, res: http.ServerResponse) => {
				seen.push({ server: name, headers: req.headers });
				if (req.url === '/cross') {
					res.statusCode = 302;
					res.setHeader('location', `http://localhost:${portB}/`);
				} else if (req.url === '/same') {
					res.statusCode = 302;
					res.setHeader('location', '/final');
				}
				res.end('ok');
			};
		}

		beforeAll(async () => {
			serverA = http.createServer(echo('A'));
			await listen(serverA, 0, '127.0.0.1');
			// @ts-expect-error `port` is definitely a number
			portA = serverA.address().port;
			serverB = http.createServer(echo('B'));
			await listen(serverB, 0, '127.0.0.1');
			// @ts-expect-error `port` is definitely a number
			portB = serverB.address().port;
		});

		beforeEach(() => {
			seen = [];
		});

		afterAll(() => {
			serverA.close();
			serverB.close();
		});

		it('should not send credentials to a different origin', async () => {
			const stream = await getUri(`http://127.0.0.1:${portA}/cross`, {
				headers: {
					Authorization: 'Bearer secret',
					Cookie: 's=1',
					'Proxy-Authorization': 'Basic Zm9vOmJhcg==',
					'X-Other': 'kept',
					connection: 'close',
				},
			});
			await toBuffer(stream);
			expect(seen).toHaveLength(2);
			expect(seen[0].server).toEqual('A');
			expect(seen[0].headers.authorization).toEqual('Bearer secret');
			expect(seen[0].headers.cookie).toEqual('s=1');
			expect(seen[1].server).toEqual('B');
			expect(seen[1].headers.authorization).toBeUndefined();
			expect(seen[1].headers.cookie).toBeUndefined();
			expect(seen[1].headers['proxy-authorization']).toBeUndefined();
			expect(seen[1].headers.host).toEqual(`localhost:${portB}`);
			expect(seen[1].headers['x-other']).toEqual('kept');
		});

		it('should not send credentials to a different origin with array headers', async () => {
			const stream = await getUri(`http://127.0.0.1:${portA}/cross`, {
				// Node.js doesn't add a `Host` header when headers are an array
				headers: [
					'Host',
					`127.0.0.1:${portA}`,
					'Authorization',
					'Bearer secret',
					'Cookie',
					's=1',
					'X-Other',
					'kept',
					'Connection',
					'close',
				],
			});
			await toBuffer(stream);
			expect(seen).toHaveLength(2);
			expect(seen[0].headers.authorization).toEqual('Bearer secret');
			expect(seen[1].server).toEqual('B');
			expect(seen[1].headers.authorization).toBeUndefined();
			expect(seen[1].headers.cookie).toBeUndefined();
			expect(seen[1].headers.host).toEqual(`localhost:${portB}`);
			expect(seen[1].headers['x-other']).toEqual('kept');
		});

		it('should not send the `auth` option to a different origin', async () => {
			const stream = await getUri(`http://127.0.0.1:${portA}/cross`, {
				headers: { connection: 'close' },
				auth: 'user:pass',
			});
			await toBuffer(stream);
			expect(seen).toHaveLength(2);
			expect(seen[0].headers.authorization).toEqual(
				`Basic ${Buffer.from('user:pass').toString('base64')}`
			);
			expect(seen[1].server).toEqual('B');
			expect(seen[1].headers.authorization).toBeUndefined();
		});

		it('should keep credentials on a same-origin redirect', async () => {
			const stream = await getUri(`http://127.0.0.1:${portA}/same`, {
				headers: {
					Authorization: 'Bearer secret',
					Cookie: 's=1',
					connection: 'close',
				},
			});
			await toBuffer(stream);
			expect(seen).toHaveLength(2);
			expect(seen[1].server).toEqual('A');
			expect(seen[1].headers.authorization).toEqual('Bearer secret');
			expect(seen[1].headers.cookie).toEqual('s=1');
		});
	});
});
