import * as fs from 'fs';
import * as crypto from 'crypto';
import * as net from 'net';
import * as tls from 'tls';
import * as http from 'http';
import * as https from 'https';
import { Readable } from 'stream';
import assert from 'assert';
import { once } from 'events';
import { listen } from 'async-listen';
import { json, req, toBuffer } from 'agent-base';
import { createProxy, ProxyServer } from 'proxy';
import { HttpsProxyAgent } from '../src';
import { parseProxyResponse } from '../src/parse-proxy-response';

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

		it('should emit "proxy" event on the request', async () => {
			server.once('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(proxyUrl);

			const r = req(serverUrl, { agent });
			const [proxyEvent] = await once(r, 'proxy');
			expect(proxyEvent.proxy).toEqual(new URL(proxyUrl.toString()).href);
			expect(proxyEvent.socket).toBeDefined();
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

		it('should receive the whole body of a non-200 response that arrives in several chunks', async () => {
			const chunkedProxy = net.createServer((socket) => {
				socket.once('data', () => {
					socket.write(
						'HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 4\r\nConnection: close\r\n\r\n'
					);
					setTimeout(() => socket.end('deny'), 50);
				});
			});
			const addr = await listen(chunkedProxy);
			try {
				const agent = new HttpsProxyAgent(
					addr.href.replace('tcp', 'http')
				);
				const res = await req('http://example.com', { agent });
				assert.equal(407, res.statusCode);

				let body = '';
				res.setEncoding('utf8');
				for await (const chunk of res) {
					body += chunk;
				}
				assert.equal('deny', body);
			} finally {
				chunkedProxy.close();
			}
		});

		it('should receive a non-200 response if the proxy closes before sending the whole body', async () => {
			const shortProxy = net.createServer((socket) => {
				socket.once('data', () => {
					socket.end(
						'HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 10\r\n\r\ndeny'
					);
				});
			});
			const addr = await listen(shortProxy);
			try {
				const agent = new HttpsProxyAgent(
					addr.href.replace('tcp', 'http')
				);
				const res = await new Promise<http.IncomingMessage>(
					(resolve, reject) => {
						http.get('http://example.com', { agent }, (res) => {
							// The body is shorter than its Content-Length, so
							// the response is reported as incomplete.
							res.once('error', (err: NodeJS.ErrnoException) => {
								assert.equal('ECONNRESET', err.code);
								resolve(res);
							});
							res.resume();
						}).once('error', reject);
					}
				);
				assert.equal(407, res.statusCode);
				assert.equal(false, res.complete);
			} finally {
				shortProxy.close();
			}
		});

		const requestErrorWhenProxyCloses = async (protocol: string) => {
			const badProxy = net.createServer((socket) => {
				socket.on('error', () => {});
				socket.once('data', () => socket.end());
			});
			const addr = await listen(badProxy);
			try {
				const agent = new HttpsProxyAgent(
					addr.href.replace('tcp', protocol)
				);
				await req('http://example.com', { agent });
			} catch (err) {
				return err as NodeJS.ErrnoException;
			} finally {
				badProxy.close();
			}
		};

		it('should emit "error" on request if HTTPS proxy closes the connection during the TLS handshake', async () => {
			const err = await requestErrorWhenProxyCloses('https');
			assert(err);
			assert.equal('ECONNRESET', err.code);
		});

		it('should emit "error" on request if HTTP proxy closes the connection before the CONNECT response', async () => {
			const err = await requestErrorWhenProxyCloses('http');
			assert(err);
			expect(err.message).toEqual(
				'Proxy connection ended before receiving CONNECT response'
			);
		});
	});

	describe('"https" module', () => {
		// Skipping these tests on older Node, since it fails with a strange error.
		// Possibly related to the `proxy` testing module.
		// The module does seem to work fine on an actual proxy though.
		const nodeVersion = parseFloat(process.versions.node);

		it('should throw an "error" when `rejectUnauthorized: false` is missing', async () => {
			const agent = new HttpsProxyAgent(proxyUrl);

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

		it('should verify the certificate against an IP address host', async () => {
			sslServer.once('request', (_req, res) => {
				res.end();
			});

			let checkedHost: string | undefined;
			const res = await req(
				`https://127.0.0.1:${sslServerUrl.port}/foo`,
				{
					agent: new HttpsProxyAgent(proxyUrl),
					ca: sslOptions.cert,
					checkServerIdentity(host) {
						checkedHost = host;
						return undefined;
					},
				}
			);
			expect(res.statusCode).toEqual(200);
			expect(checkedHost).toEqual('127.0.0.1');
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

	describe('TLS options given to the constructor', () => {
		it('should apply `rejectUnauthorized` to the target server over an HTTP proxy', async () => {
			sslServer.once('request', (_req, res) => {
				res.end();
			});

			const agent = new HttpsProxyAgent(proxyUrl, {
				rejectUnauthorized: false,
			});

			const res = await req(sslServerUrl, { agent });
			expect(res.statusCode).toEqual(200);
			res.resume();
		});

		it('should apply `rejectUnauthorized` to the target server over an HTTPS proxy', async () => {
			sslServer.once('request', (_req, res) => {
				res.end();
			});

			const agent = new HttpsProxyAgent(sslProxyUrl, {
				rejectUnauthorized: false,
			});

			const res = await req(sslServerUrl, { agent });
			expect(res.statusCode).toEqual(200);
			res.resume();
		});

		it('should apply `secureOptions` to the target server', async () => {
			sslServer.once('request', (req, res) => {
				res.end((req.socket as tls.TLSSocket).getProtocol());
			});

			const agent = new HttpsProxyAgent(proxyUrl, {
				rejectUnauthorized: false,
				secureOptions: crypto.constants.SSL_OP_NO_TLSv1_3,
			});

			const res = await req(sslServerUrl, { agent });
			expect((await toBuffer(res)).toString()).toEqual('TLSv1.2');
		});

		it('should let per-request options take precedence', async () => {
			sslServer.once('request', (req, res) => {
				res.end((req.socket as tls.TLSSocket).getProtocol());
			});

			const agent = new HttpsProxyAgent(proxyUrl, {
				rejectUnauthorized: false,
				maxVersion: 'TLSv1.2',
			});

			const res = await req(sslServerUrl, {
				agent,
				maxVersion: 'TLSv1.3',
			});
			expect((await toBuffer(res)).toString()).toEqual('TLSv1.3');
		});

		it('should use the target host as `servername`, not the one given for the proxy', async () => {
			let proxyServername: string | false | undefined;
			sslProxy.once('secureConnection', (socket: tls.TLSSocket) => {
				proxyServername = socket.servername;
			});
			let targetServername: string | false | undefined;
			sslServer.once('secureConnection', (socket: tls.TLSSocket) => {
				targetServername = socket.servername;
			});
			sslServer.once('request', (_req, res) => {
				res.end();
			});

			const agent = new HttpsProxyAgent(sslProxyUrl, {
				rejectUnauthorized: false,
				servername: 'proxy.test',
			});

			const res = await req(`https://localhost:${sslServerUrl.port}/`, {
				agent,
			});
			expect(res.statusCode).toEqual(200);
			res.resume();
			expect(proxyServername).toEqual('proxy.test');
			expect(targetServername).toEqual('localhost');
		});

		it('should not send the proxy `headers` to the target server', async () => {
			sslServer.once('request', (req, res) => {
				res.end(JSON.stringify(req.headers));
			});

			const agent = new HttpsProxyAgent(proxyUrl, {
				rejectUnauthorized: false,
				headers: { 'X-Proxy-Only': 'yes' },
			});

			const res = await req(sslServerUrl, { agent });
			const body = await json(res);
			expect(body['x-proxy-only']).toBeUndefined();
		});

		it('should apply the options to the target server after a 407 retry', async () => {
			sslServer.once('request', (_req, res) => {
				res.end();
			});

			let challenged = false;
			const authProxy = net.createServer((socket) => {
				socket.once('data', () => {
					if (!challenged) {
						challenged = true;
						socket.end(
							'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n'
						);
						return;
					}
					const target = net.connect(
						parseInt(sslServerUrl.port, 10),
						'127.0.0.1',
						() => {
							socket.write(
								'HTTP/1.1 200 Connection Established\r\n\r\n'
							);
							socket.pipe(target).pipe(socket);
						}
					);
					target.on('error', () => socket.destroy());
				});
			});
			const authProxyUrl = await listen(authProxy, 0, '127.0.0.1');
			const agent = new HttpsProxyAgent(authProxyUrl, {
				rejectUnauthorized: false,
				onProxyAuth: async () => ({
					headers: { 'Proxy-Authorization': 'Basic dGVzdA==' },
				}),
			});

			try {
				const res = await req(sslServerUrl, { agent });
				expect(res.statusCode).toEqual(200);
				res.resume();
				expect(challenged).toEqual(true);
			} finally {
				agent.destroy();
				authProxy.close();
			}
		});
	});

	describe('socket event race condition', () => {
		it('should defer socket.resume() to allow listener attachment', async () => {
			// Verify that the `resume` function uses `setImmediate`
			// to defer `socket.resume()`, preventing data from being
			// emitted before the HTTP client attaches its listeners.

			// Create a target HTTP server
			const targetServer = http.createServer((_req, res) => {
				res.end(JSON.stringify({ hello: 'world' }));
			});
			await new Promise<void>((resolve) =>
				targetServer.listen(0, '127.0.0.1', resolve)
			);
			const targetAddr = targetServer.address() as net.AddressInfo;

			// Create a custom proxy server
			const customProxy = net.createServer((socket) => {
				socket.once('data', () => {
					// Do not lose the request data that arrives before
					// the target connection is established.
					socket.pause();
					socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
					const target = net.connect(
						targetAddr.port,
						'127.0.0.1',
						() => {
							socket.pipe(target);
							target.pipe(socket);
						}
					);
					target.on('error', () => {});
					socket.on('error', () => {});
				});
			});
			await new Promise<void>((resolve) =>
				customProxy.listen(0, '127.0.0.1', resolve)
			);
			const proxyAddr = customProxy.address() as net.AddressInfo;
			const customProxyUrl = new URL(
				`http://127.0.0.1:${proxyAddr.port}`
			);

			try {
				const agent = new HttpsProxyAgent(customProxyUrl);
				const targetUrl = new URL(
					`http://127.0.0.1:${targetAddr.port}`
				);
				const res = await req(targetUrl, { agent });
				const body = await json(res);
				expect(body).toEqual({ hello: 'world' });
			} finally {
				targetServer.close();
				customProxy.close();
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

	describe('CONNECT response with trailing bytes', () => {
		it('should keep origin bytes sent together with the CONNECT 200 response', async () => {
			const banner = 'SSH-2.0-origin\r\n';
			const proxy = net.createServer((socket) => {
				socket.once('data', () => {
					socket.write(
						'HTTP/1.1 200 Connection Established\r\n\r\n' + banner
					);
				});
			});
			await new Promise<void>((resolve) =>
				proxy.listen(0, '127.0.0.1', resolve)
			);
			const proxyAddr = proxy.address() as net.AddressInfo;
			const agent = new HttpsProxyAgent(
				`http://127.0.0.1:${proxyAddr.port}`
			);

			try {
				const received = await new Promise<string>(
					(resolve, reject) => {
						const request = http.request({
							host: 'example.test',
							port: 80,
							agent,
						});
						request.on('socket', (socket) => {
							socket.once('data', (chunk) =>
								resolve(chunk.toString())
							);
						});
						request.on('error', () => {
							// The banner is not an HTTP response, so the client parser
							// reports an error after the bytes have already arrived.
						});
						request.end();
						setTimeout(
							() =>
								reject(
									new Error(
										'timed out waiting for origin bytes'
									)
								),
							2000
						);
					}
				);
				assert.equal(received, banner);
			} finally {
				agent.destroy();
				proxy.close();
			}
		});

		it('should keep origin bytes sent together with the CONNECT 200 response after a 407 retry', async () => {
			const banner = 'SSH-2.0-origin\r\n';
			let challenged = false;
			const proxy = net.createServer((socket) => {
				let responded = false;
				socket.on('data', () => {
					if (responded) {
						return;
					}
					if (!challenged) {
						challenged = true;
						socket.write(
							'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n'
						);
						return;
					}
					responded = true;
					socket.write(
						'HTTP/1.1 200 Connection Established\r\n\r\n' + banner
					);
				});
			});
			await new Promise<void>((resolve) =>
				proxy.listen(0, '127.0.0.1', resolve)
			);
			const proxyAddr = proxy.address() as net.AddressInfo;
			const agent = new HttpsProxyAgent(
				`http://127.0.0.1:${proxyAddr.port}`,
				{
					onProxyAuth: async () => ({
						headers: { 'Proxy-Authorization': 'Basic dGVzdA==' },
					}),
				}
			);

			try {
				const received = await new Promise<string>(
					(resolve, reject) => {
						const request = http.request({
							host: 'example.test',
							port: 80,
							agent,
						});
						request.on('socket', (socket) => {
							socket.once('data', (chunk) =>
								resolve(chunk.toString())
							);
						});
						request.on('error', () => {
							// The banner is not an HTTP response, so the client parser
							// reports an error after the bytes have already arrived.
						});
						request.end();
						setTimeout(
							() =>
								reject(
									new Error(
										'timed out waiting for origin bytes'
									)
								),
							2000
						);
					}
				);
				assert.equal(received, banner);
			} finally {
				agent.destroy();
				proxy.close();
			}
		});
	});

	describe('CONNECT response size', () => {
		it('should emit "error" on request if the proxy response headers are too large', async () => {
			let proxySocket: net.Socket | undefined;
			const bigProxy = net.createServer((socket) => {
				proxySocket = socket;
				socket.on('error', () => {});
				socket.once('data', () => {
					// Never ends the headers, and keeps the connection open.
					socket.write(
						`HTTP/1.1 200 OK\r\nX-Padding: ${'a'.repeat(
							100 * 1024
						)}\r\n`
					);
				});
			});
			const addr = await listen(bigProxy);
			let err: Error | undefined;
			try {
				const agent = new HttpsProxyAgent(
					addr.href.replace('tcp', 'http')
				);
				await req('http://example.com', { agent });
			} catch (_err) {
				err = _err as Error;
			}
			try {
				assert(err);
				expect(err.message).toEqual(
					'Proxy CONNECT response headers too large'
				);
				// The agent closed the connection to the proxy.
				assert(proxySocket);
				const socket = proxySocket;
				if (!socket.destroyed) {
					// Not `once()`, which rejects on the ECONNRESET "error".
					await new Promise((resolve) =>
						socket.once('close', resolve)
					);
				}
			} finally {
				bigProxy.close();
			}
		});

		// Pushes `data` one byte at a time, each in its own tick, like a proxy
		// that sends one byte per TCP packet.
		const oneByteAtATime = (data: Buffer) => {
			let offset = 0;
			return new Readable({
				read() {
					process.nextTick(() => {
						if (offset < data.length) {
							this.push(data.subarray(offset, ++offset));
						} else {
							this.push(null);
						}
					});
				},
			});
		};

		// Before, every chunk made the whole response so far get copied and
		// searched again, so this took many seconds.
		it('should parse large response headers received one byte at a time', async () => {
			const padding = 'a'.repeat(60 * 1024);
			const response = Buffer.from(
				`HTTP/1.1 200 Connection established\r\nX-Padding: ${padding}\r\nX-Other: b\r\n\r\norigin`
			);
			const { connect, buffered } = await parseProxyResponse(
				oneByteAtATime(response)
			);
			assert.equal(200, connect.statusCode);
			assert.equal('Connection established', connect.statusText);
			assert.equal(padding, connect.headers['x-padding']);
			assert.equal('b', connect.headers['x-other']);
			assert(buffered.equals(response.subarray(0, buffered.length)));
		});

		it('should parse a large non-200 response body received one byte at a time', async () => {
			const body = 'a'.repeat(60 * 1024);
			const response = Buffer.from(
				`HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: ${body.length}\r\n\r\n${body}`
			);
			const { connect, buffered } = await parseProxyResponse(
				oneByteAtATime(response)
			);
			assert.equal(407, connect.statusCode);
			assert(buffered.equals(response));
		});
	});

	describe('`timeout` option', () => {
		// Resolves with the request's "error" or "timeout", or rejects if
		// neither happens within 2 seconds.
		const waitForTimeout = (
			url: URL,
			opts: https.RequestOptions
		): Promise<Error | 'timeout'> =>
			new Promise((resolve, reject) => {
				const timer = setTimeout(
					() => reject(new Error('request did not time out')),
					2000
				);
				const r = (url.protocol === 'https:' ? https : http).get(
					url,
					opts
				);
				r.on('error', (err) => {
					clearTimeout(timer);
					resolve(err);
				});
				r.on('timeout', () => {
					clearTimeout(timer);
					r.destroy();
					resolve('timeout');
				});
			});

		const silentProxyTimeout = async (protocol: 'http' | 'https') => {
			const silentProxy =
				protocol === 'https'
					? tls.createServer(sslOptions)
					: net.createServer();
			const sockets: net.Socket[] = [];
			silentProxy.on(
				protocol === 'https' ? 'secureConnection' : 'connection',
				(socket: net.Socket) => {
					socket.on('error', () => {});
					sockets.push(socket);
				}
			);
			const addr = await listen(silentProxy);
			const agent = new HttpsProxyAgent(
				addr.href.replace('tcp', protocol),
				{ timeout: 100, rejectUnauthorized: false }
			);
			try {
				return await waitForTimeout(serverUrl, { agent });
			} finally {
				for (const socket of sockets) socket.destroy();
				silentProxy.close();
			}
		};

		it('should emit "error" on request if HTTP proxy does not answer the CONNECT request in time', async () => {
			const err = await silentProxyTimeout('http');
			assert(err instanceof Error);
			expect(err.message).toEqual('Proxy connection timed out');
		});

		it('should emit "error" on request if HTTPS proxy does not answer the CONNECT request in time', async () => {
			const err = await silentProxyTimeout('https');
			assert(err instanceof Error);
			expect(err.message).toEqual('Proxy connection timed out');
		});

		it('should emit "timeout" on request if HTTP server does not respond in time', async () => {
			// `server` has no "request" listener, so it never responds
			const agent = new HttpsProxyAgent(proxyUrl, { timeout: 100 });
			expect(await waitForTimeout(serverUrl, { agent })).toEqual(
				'timeout'
			);
		});

		it('should emit "timeout" on request if HTTPS server does not respond in time', async () => {
			// `sslServer` has no "request" listener, so it never responds
			const agent = new HttpsProxyAgent(proxyUrl, { timeout: 100 });
			expect(
				await waitForTimeout(sslServerUrl, {
					agent,
					rejectUnauthorized: false,
				})
			).toEqual('timeout');
		});
	});
});
