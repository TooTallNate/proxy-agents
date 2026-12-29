import * as fs from 'fs';
import * as net from 'net';
import * as http from 'http';
import * as https from 'https';
import assert from 'assert';
import { once } from 'events';
import { listen } from 'async-listen';
import { json, req } from 'agent-base';
import { createProxy, ProxyServer } from 'proxy';
import { HttpsProxyAgent } from '../src';

const sslOptions = {
	key: fs.readFileSync(`${__dirname}/ssl-cert-snakeoil.key`),
	cert: fs.readFileSync(`${__dirname}/ssl-cert-snakeoil.pem`),
};

const testIf = (condition: boolean, ...args: Parameters<typeof test>) =>
	condition ? test(...args) : test.skip(...args);

describe('HttpsProxyAgent', () => {
	let server: http.Server;
	let serverUrl: URL;

	let sslServer: https.Server;
	let sslServerUrl: URL;

	let proxy: ProxyServer;
	let proxyUrl: URL;

	let sslProxy: ProxyServer;
	let sslProxyUrl: URL;

	beforeAll(async () => {
		// setup target HTTP server
		server = http.createServer();
		serverUrl = await listen(server);
	});

	beforeAll(async () => {
		// setup HTTP proxy server
		proxy = createProxy();
		proxyUrl = await listen(proxy);
	});

	beforeAll(async () => {
		// setup target HTTPS server
		sslServer = https.createServer(sslOptions);
		sslServerUrl = await listen(sslServer);
	});

	beforeAll(async () => {
		// setup SSL HTTP proxy server
		sslProxy = createProxy(https.createServer(sslOptions));
		sslProxyUrl = await listen(sslProxy);
	});

	beforeEach(() => {
		server.removeAllListeners('request');
		sslServer.removeAllListeners('request');
	});

	// shut down the test HTTP servers
	afterAll(() => {
		server.close();
		proxy.close();
		sslServer.close();
		sslProxy.close();
	});

	describe('constructor', () => {
		it('should throw an Error if no "proxy" argument is given', () => {
			assert.throws(() => {
				new HttpsProxyAgent('');
			});
		});
		it('should accept a "string" proxy argument', () => {
			const agent = new HttpsProxyAgent(proxyUrl.href);
			assert.equal(proxyUrl.hostname, agent.proxy.hostname);
			assert.equal(proxyUrl.port, agent.proxy.port);
		});
		it('should accept a `URL` instance proxy argument', () => {
			const agent = new HttpsProxyAgent(proxyUrl);
			assert.equal(proxyUrl.hostname, agent.proxy.hostname);
			assert.equal(proxyUrl.port, agent.proxy.port);
		});
	});

	describe('"http" module', () => {
		beforeEach(() => {
			delete proxy.authenticate;
		});

		it('should work over an HTTP proxy', async () => {
			server.once('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(proxyUrl);

			const r = req(serverUrl, { agent });
			const [connect] = await once(r, 'proxyConnect');
			expect(connect.statusCode).toEqual(200);
			expect(connect.statusText).toEqual('Connection established');
			expect('date' in connect.headers).toBe(true);

			const res = await r;
			const body = await json(res);
			assert.equal(serverUrl.host, body.host);
		});

		it('should work over an HTTPS proxy', async () => {
			server.once('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(sslProxyUrl, {
				rejectUnauthorized: false,
			});

			const r = req(serverUrl, { agent });
			const [connect] = await once(agent, 'proxyConnect');
			expect(connect.statusCode).toEqual(200);
			expect(connect.statusText).toEqual('Connection established');
			const res = await r;
			const body = await json(res);
			assert.equal(serverUrl.host, body.host);
		});
		it('should receive the 407 authorization code on the `http.ClientResponse`', async () => {
			// reject all auth requests
			proxy.authenticate = () => false;

			const agent = new HttpsProxyAgent(proxyUrl);

			const res = await req('http://example.com', { agent });
			assert.equal(407, res.statusCode);
			assert('proxy-authenticate' in res.headers);
		});
		it('should not error if the proxy responds with 407 and the request is aborted', async () => {
			// reject all auth requests
			proxy.authenticate = () => false;

			const req = http.get(
				{
					agent: new HttpsProxyAgent(proxyUrl),
				},
				(res) => {
					assert.equal(407, res.statusCode);
					req.abort();
				}
			);

			await once(req, 'abort');
		});
		it('should emit an "end" event on the `http.IncomingMessage` if the proxy responds with non-200 status code', async () => {
			proxy.authenticate = () => false;

			const agent = new HttpsProxyAgent(proxyUrl);

			const res = await req('http://example.com', {
				agent,
			});
			assert.equal(407, res.statusCode);

			res.resume();
			await once(res, 'end');
		});

		it('should emit an "error" event on the `http.ClientRequest` if the proxy does not exist', async () => {
			// port 4 is a reserved, but "unassigned" port
			const agent = new HttpsProxyAgent('http://localhost:4');

			let err: NodeJS.ErrnoException | undefined;
			try {
				await req('http://nodejs.org', { agent });
			} catch (_err) {
				err = _err as NodeJS.ErrnoException;
			}
			assert(err);
			assert.equal('ECONNREFUSED', err.code);
		});

		it('should allow custom proxy "headers" object', async () => {
			const agent = new HttpsProxyAgent(serverUrl, {
				headers: {
					Foo: 'bar',
				},
			});

			const connectPromise = once(server, 'connect');

			http.get({ agent }).on('error', () => {
				// "error" happens because agent didn't receive proper
				// CONNECT response before the socket was closed.
				// We can safely ignore that.
			});

			const [req, socket] = await connectPromise;
			assert.equal('CONNECT', req.method);
			assert.equal('bar', req.headers.foo);
			socket.destroy();
		});

		it('should allow custom proxy "headers" function', async () => {
			let count = 1;
			const agent = new HttpsProxyAgent(serverUrl, {
				headers: () => ({ number: count++ }),
			});

			const connectPromise = once(server, 'connect');
			http.get({ agent }).on('error', () => {
				// "error" happens because agent didn't receive proper
				// CONNECT response before the socket was closed.
				// We can safely ignore that.
			});

			const [req, socket] = await connectPromise;
			assert.equal('CONNECT', req.method);
			assert.equal('1', req.headers.number);
			socket.destroy();

			const connectPromise2 = once(server, 'connect');
			http.get({ agent }).on('error', () => {
				// "error" happens because agent didn't receive proper
				// CONNECT response before the socket was closed.
				// We can safely ignore that.
			});

			const [req2, socket2] = await connectPromise2;
			assert.equal('CONNECT', req2.method);
			assert.equal('2', req2.headers.number);
			socket2.destroy();
		});

		it('should work with `keepAlive: true`', async () => {
			server.on('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(proxyUrl, { keepAlive: true });

			try {
				const res = await req(serverUrl, { agent });
				expect(res.headers.connection).toEqual('keep-alive');
				res.resume();
				const s1 = res.socket;
				await once(s1, 'free');

				const res2 = await req(serverUrl, { agent });
				expect(res2.headers.connection).toEqual('keep-alive');
				res2.resume();
				const s2 = res2.socket;
				assert(s1 === s2);
				await once(s2, 'free');
			} finally {
				agent.destroy();
			}
		});

		it('should emit "error" on request if proxy has invalid header', async () => {
			const badProxy = net.createServer((socket) => {
				socket.write(
					'HTTP/1.1 200 Connection established\r\nbadheader\r\n\r\n'
				);
			});
			const addr = await listen(badProxy);
			let err: Error | undefined;
			try {
				const agent = new HttpsProxyAgent(
					addr.href.replace('tcp', 'http')
				);
				await req('http://example.com', { agent });
			} catch (_err) {
				err = _err as Error;
			} finally {
				badProxy.close();
			}
			assert(err);
			expect(err.message).toEqual(
				'Invalid header from proxy CONNECT response: "badheader"'
			);
		});
	});

	describe('"https" module', () => {
		// Skipping these tests on older Node, since it fails with a strange error.
		// Possibly related to the `proxy` testing module.
		// The module does seem to work fine on an actual proxy though.
		const nodeVersion = parseFloat(process.versions.node);

		it('should throw an "error" when `rejectUnauthorized: false` is missing', async () => {
			const agent = new HttpsProxyAgent(sslProxyUrl, {
				rejectUnauthorized: false,
			});

			let err: Error | undefined;
			try {
				await req(sslServerUrl, {
					agent,
				});
			} catch (_err) {
				err = _err as Error;
			}
			assert(err);
			expect(err.message).toMatch(/self( |-)signed certificate/);
		});

		testIf(
			nodeVersion >= 18,
			'should work over an HTTP proxy',
			async () => {
				sslServer.once('request', (req, res) => {
					res.end(JSON.stringify(req.headers));
				});

				const agent = new HttpsProxyAgent(proxyUrl);

				const res = await req(sslServerUrl, {
					rejectUnauthorized: false,
					agent,
				});
				const body = await json(res);
				assert.equal(sslServerUrl.host, body.host);
			}
		);

		testIf(
			nodeVersion >= 18,
			'should work over an HTTPS proxy',
			async () => {
				sslServer.once('request', (req, res) => {
					res.end(JSON.stringify(req.headers));
				});

				const agent = new HttpsProxyAgent(sslProxyUrl, {
					rejectUnauthorized: false,
				});

				const res = await req(sslServerUrl, {
					agent,
					rejectUnauthorized: false,
				});
				const body = await json(res);
				assert.equal(sslServerUrl.host, body.host);
			}
		);

		testIf(
			nodeVersion >= 18,
			'should not send a port number for the default port',
			async () => {
				sslServer.once('request', (req, res) => {
					res.end(JSON.stringify(req.headers));
				});

				const agent = new HttpsProxyAgent(sslProxyUrl, {
					rejectUnauthorized: false,
				});
				agent.defaultPort = parseInt(sslServerUrl.port, 10);

				const res = await req(sslServerUrl, {
					agent,
					rejectUnauthorized: false,
				});
				const body = await json(res);
				assert.equal(sslServerUrl.hostname, body.host);
			}
		);

		it('should work with `keepAlive: true`', async () => {
			sslServer.on('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(sslProxyUrl, {
				keepAlive: true,
				rejectUnauthorized: false,
			});

			try {
				const res = await req(sslServerUrl, {
					agent,
					rejectUnauthorized: false,
				});
				expect(res.headers.connection).toEqual('keep-alive');
				res.resume();
				const s1 = res.socket;
				await once(s1, 'free');

				const res2 = await req(sslServerUrl, {
					agent,
					rejectUnauthorized: false,
				});
				expect(res2.headers.connection).toEqual('keep-alive');
				res2.resume();
				const s2 = res2.socket;
				assert(s1 === s2);
				await once(s2, 'free');
			} finally {
				agent.destroy();
			}
		});
	});

	describe('non-200 CONNECT response for an "https" target', () => {
		const body = 'from proxy';
		const tail = `Content-Type: text/plain\r\nContent-Length: ${body.length}\r\n\r\n${body}`;

		// Sends `reply` as the CONNECT response, and records whether a TLS
		// ClientHello arrives afterwards.
		async function requestThroughProxy(reply: string) {
			let gotClientHello = false;
			const proxy = net.createServer((socket) => {
				socket.on('error', () => {});
				socket.once('data', () => {
					socket.write(reply);
					socket.on('data', (d) => {
						if (d[0] === 0x16) gotClientHello = true;
					});
				});
			});
			await new Promise<void>((resolve) =>
				proxy.listen(0, '127.0.0.1', resolve)
			);
			const { port } = proxy.address() as net.AddressInfo;
			const agent = new HttpsProxyAgent(`http://127.0.0.1:${port}`);
			try {
				const result = await new Promise<
					{ res: http.IncomingMessage; body: string } | { err: Error }
				>((resolve) => {
					const request = https.get(
						'https://example.test/',
						{ agent },
						(res) => {
							let b = '';
							res.setEncoding('utf8');
							res.on('data', (d) => (b += d));
							res.on('end', () => resolve({ res, body: b }));
						}
					);
					request.on('error', (err) => resolve({ err }));
				});
				return { result, gotClientHello };
			} finally {
				agent.destroy();
				proxy.close();
			}
		}

		it.each([
			['a 2xx response', `HTTP/1.1 201 Created\r\n${tail}`],
			[
				'a redirect',
				'HTTP/1.1 302 Found\r\nLocation: http://example.test/\r\nContent-Length: 0\r\n\r\n',
			],
			[
				'a 1xx response followed by a 200 response',
				`HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\n${tail}`,
			],
		])(
			'should emit "error" on request instead of passing on %s',
			async (_name, reply) => {
				const { result, gotClientHello } = await requestThroughProxy(
					reply
				);
				assert('err' in result, 'expected an "error" event');
				expect(result.err.message).toMatch(
					/Unexpected proxy CONNECT response status/
				);
				assert.equal(gotClientHello, false);
			}
		);

		it('should still pass on an error response', async () => {
			const { result } = await requestThroughProxy(
				`HTTP/1.1 502 Bad Gateway\r\n${tail}`
			);
			assert('res' in result, 'expected a response');
			assert.equal(result.res.statusCode, 502);
			assert.equal(result.body, body);
		});
	});
});
