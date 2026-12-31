import * as net from 'net';
import * as http from 'http';
import assert from 'assert';
import { listen } from 'async-listen';
import { createProxy, ProxyServer } from '../src/proxy';
import { once } from 'events';

describe('proxy', () => {
	let proxy: ProxyServer;
	let proxyUrl: URL;

	let server: http.Server;
	let serverUrl: URL;

	beforeAll(async () => {
		// setup proxy server
		proxy = createProxy(http.createServer());
		proxyUrl = await listen(proxy);
	});

	beforeAll(async () => {
		// setup target server
		server = http.createServer();
		serverUrl = await listen(server);
	});

	afterAll(() => {
		proxy.close();
		server.close();
	});

	beforeEach(() => {
		server.removeAllListeners('request');
	});

	// Sends one raw request to the proxy and returns the status line
	async function rawRequest(data: string): Promise<string> {
		const socket = net.connect({ port: +proxyUrl.port });
		await once(socket, 'connect');
		socket.setEncoding('utf8');
		socket.write(data);
		const [answer] = await once(socket, 'data');
		socket.destroy();
		return String(answer).split('\r\n')[0];
	}

	// The proxy still answers a normal request, so it hasn't crashed
	async function expectProxyAlive() {
		server.once('request', (_req, res) => res.end());
		const status = await rawRequest(
			`GET ${serverUrl.href} HTTP/1.1\r\nHost: ${serverUrl.host}\r\nConnection: close\r\n\r\n`
		);
		expect(status).toEqual('HTTP/1.1 200 OK');
	}

	describe('malformed requests', () => {
		it.each(['http://[', 'http://?', '//a:b@[', '//', 'http://a:99999/'])(
			'should respond 400 to the request URL %j',
			async (target) => {
				const status = await rawRequest(
					`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`
				);
				expect(status).toEqual('HTTP/1.1 400 Bad Request');
				await expectProxyAlive();
			}
		);

		it('should respond 400 to more than one "Host" header', async () => {
			const status = await rawRequest(
				`GET ${serverUrl.href} HTTP/1.1\r\nHost: a\r\nHost: b\r\nConnection: close\r\n\r\n`
			);
			expect(status).toEqual('HTTP/1.1 400 Bad Request');
			await expectProxyAlive();
		});

		it('should not forward the hop-by-hop "Trailer" request header', async () => {
			let trailer: string | undefined = 'not called';
			server.once('request', (req, res) => {
				trailer = req.headers.trailer;
				res.end();
			});
			const status = await rawRequest(
				`GET ${serverUrl.href} HTTP/1.1\r\nHost: ${serverUrl.host}\r\nTrailer: x\r\nConnection: close\r\n\r\n`
			);
			expect(status).toEqual('HTTP/1.1 200 OK');
			expect(trailer).toBeUndefined();
			await expectProxyAlive();
		});

		it.each([
			['200 OK\r\nTrailer: x', '200 OK'],
			['099 Odd', '502 Bad Gateway'],
		])(
			'should survive the upstream response %j',
			async (head, expected) => {
				const upstream = net.createServer((s) => {
					s.on('error', () => {
						// the proxy may reset the connection
					});
					s.once('data', () =>
						s.end(`HTTP/1.1 ${head}\r\nContent-Length: 0\r\n\r\n`)
					);
				});
				const url = await listen(upstream);
				try {
					const status = await rawRequest(
						`GET http://${url.host}/ HTTP/1.1\r\nHost: ${url.host}\r\nConnection: close\r\n\r\n`
					);
					expect(status).toEqual(`HTTP/1.1 ${expected}`);
				} finally {
					upstream.close();
				}
				await expectProxyAlive();
			}
		);
	});

	describe('chunked request bodies', () => {
		// A body that looks like a second request, if it isn't framed
		const smuggled = () =>
			`GET /smuggled HTTP/1.1\r\nHost: ${serverUrl.host}\r\n\r\n`;
		const chunk = (data: string) =>
			`${Buffer.byteLength(data).toString(16)}\r\n${data}\r\n0\r\n\r\n`;

		it.each(['GET', 'HEAD', 'DELETE', 'OPTIONS', 'TRACE', 'POST'])(
			'should forward the chunked body of a %s request as one request',
			async (method) => {
				const received: string[] = [];
				server.on('request', (req, res) => {
					let body = '';
					req.setEncoding('utf8');
					req.on('data', (d) => (body += d));
					req.on('end', () => {
						received.push(
							`${req.method} ${req.url} ${
								req.headers['transfer-encoding']
							} ${JSON.stringify(body)}`
						);
						res.end();
					});
				});
				const status = await rawRequest(
					`${method} ${serverUrl.href} HTTP/1.1\r\nHost: ${
						serverUrl.host
					}\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n${chunk(
						smuggled()
					)}`
				);
				expect(status).toEqual('HTTP/1.1 200 OK');
				// a smuggled request would arrive right after
				await new Promise((r) => setTimeout(r, 100));
				expect(received).toEqual([
					`${method} / chunked ${JSON.stringify(smuggled())}`,
				]);
			}
		);

		it('should keep the other transfer codings', async () => {
			let received = '';
			server.once('request', (req, res) => {
				let body = '';
				req.setEncoding('utf8');
				req.on('data', (d) => (body += d));
				req.on('end', () => {
					received = `${req.headers['transfer-encoding']} ${body}`;
					res.end();
				});
			});
			const status = await rawRequest(
				`GET ${serverUrl.href} HTTP/1.1\r\nHost: ${
					serverUrl.host
				}\r\nTransfer-Encoding: gzip, chunked\r\nConnection: close\r\n\r\n${chunk(
					'not really gzip'
				)}`
			);
			expect(status).toEqual('HTTP/1.1 200 OK');
			expect(received).toEqual('gzip, chunked not really gzip');
		});

		describe('with `insecureHTTPParser`', () => {
			let insecureProxy: ProxyServer;
			let insecureProxyUrl: URL;

			beforeAll(async () => {
				insecureProxy = createProxy(
					http.createServer({ insecureHTTPParser: true })
				);
				insecureProxyUrl = await listen(insecureProxy);
			});

			afterAll(() => insecureProxy.close());

			async function insecureRequest(data: string): Promise<string> {
				const socket = net.connect({ port: +insecureProxyUrl.port });
				await once(socket, 'connect');
				socket.setEncoding('utf8');
				socket.write(data);
				const [answer] = await once(socket, 'data');
				socket.destroy();
				return String(answer).split('\r\n')[0];
			}

			it('should respond 400 when "chunked" is not the last transfer coding', async () => {
				let called = false;
				server.once('request', (_req, res) => {
					called = true;
					res.end();
				});
				const status = await insecureRequest(
					`GET ${serverUrl.href} HTTP/1.1\r\nHost: ${serverUrl.host}\r\nTransfer-Encoding: chunked, gzip\r\nConnection: close\r\n\r\n`
				);
				expect(status).toEqual('HTTP/1.1 400 Bad Request');
				expect(called).toBe(false);
			});

			it('should not forward "Content-Length" next to "Transfer-Encoding"', async () => {
				let received = '';
				server.once('request', (req, res) => {
					let body = '';
					req.setEncoding('utf8');
					req.on('data', (d) => (body += d));
					req.on('end', () => {
						received = `${req.headers['content-length']} ${req.headers['transfer-encoding']} ${body}`;
						res.end();
					});
				});
				const status = await insecureRequest(
					`GET ${serverUrl.href} HTTP/1.1\r\nHost: ${
						serverUrl.host
					}\r\nContent-Length: 3\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n${chunk(
						'hello'
					)}`
				);
				expect(status).toEqual('HTTP/1.1 200 OK');
				expect(received).toEqual('undefined chunked hello');
			});
		});
	});

	it('should proxy HTTP GET requests (keep-alive)', async () => {
		let requestCount = 0;

		server.on('request', (req, res) => {
			requestCount++;
			// ensure headers are being proxied
			expect(req.headers['user-agent']).toEqual('curl/7.30.0');
			expect(req.headers.host).toEqual(serverUrl.host);
			expect(req.headers.accept).toEqual('*/*');
			res.end();
		});

		const socket = net.connect({ port: +proxyUrl.port });
		await once(socket, 'connect');
		socket.write(
			'GET http://' +
				serverUrl.host +
				'/ HTTP/1.1\r\n' +
				'User-Agent: curl/7.30.0\r\n' +
				'Host: ' +
				serverUrl.host +
				'\r\n' +
				'Accept: */*\r\n' +
				'Proxy-Connection: Keep-Alive\r\n' +
				'\r\n'
		);

		socket.setEncoding('utf8');
		const [data] = await once(socket, 'data');
		assert(0 == data.indexOf('HTTP/1.1 200 OK\r\n'));
		assert(requestCount);

		socket.write(
			'GET http://' +
				serverUrl.host +
				'/ HTTP/1.1\r\n' +
				'User-Agent: curl/7.30.0\r\n' +
				'Host: ' +
				serverUrl.host +
				'\r\n' +
				'Accept: */*\r\n' +
				'Proxy-Connection: Keep-Alive\r\n' +
				'\r\n'
		);
		const [data2] = await once(socket, 'data');
		assert(0 == data2.indexOf('HTTP/1.1 200 OK\r\n'));

		socket.destroy();
	});

	it('should establish connection for CONNECT requests (keep-alive)', async () => {
		let requestCount = 0;

		server.on('request', (req, res) => {
			requestCount++;
			// ensure headers are being proxied
			expect(req.headers.host).toEqual(serverUrl.host);
			expect(req.headers.foo).toEqual('bar');
			res.end();
		});

		const socket = net.connect({ port: +proxyUrl.port });
		await once(socket, 'connect');

		socket.write(
			'CONNECT ' +
				serverUrl.host +
				' HTTP/1.1\r\n' +
				'Host: ' +
				serverUrl.host +
				'\r\n' +
				'User-Agent: curl/7.30.0\r\n' +
				'Proxy-Connection: Keep-Alive\r\n' +
				'\r\n'
		);

		socket.setEncoding('utf8');
		const [data] = await once(socket, 'data');
		assert(0 == data.indexOf('HTTP/1.1 200 Connection established\r\n'));
		expect(requestCount).toEqual(0);

		socket.write(
			'GET / HTTP/1.1\r\n' +
				'Host: ' +
				serverUrl.host +
				'\r\n' +
				'Connection: Keep-Alive\r\n' +
				'Foo: bar\r\n' +
				'\r\n'
		);

		const [data2] = await once(socket, 'data');
		expect(data2.includes('Connection: keep-alive')).toEqual(true);
		expect(requestCount).toEqual(1);

		socket.write(
			'GET / HTTP/1.1\r\n' +
				'Host: ' +
				serverUrl.host +
				'\r\n' +
				'Connection: Keep-Alive\r\n' +
				'Foo: bar\r\n' +
				'\r\n'
		);

		const [data3] = await once(socket, 'data');
		expect(data3.includes('Connection: keep-alive')).toEqual(true);
		expect(requestCount).toEqual(2);

		socket.destroy();
	});

	it('should forward data sent before the CONNECT response', async () => {
		const target = net.createServer((s) => s.pipe(s));
		const targetUrl = await listen(target);
		const socket = net.connect({ port: +proxyUrl.port });
		await once(socket, 'connect');

		// sent while the proxy is still connecting to the target
		proxy.once('connect', () => socket.write('bar'));

		const host = `localhost:${targetUrl.port}`;
		socket.write(`CONNECT ${host} HTTP/1.1\r\nHost: ${host}\r\n\r\nfoo`);

		socket.setEncoding('utf8');
		let data = '';
		for await (const chunk of socket) {
			data += chunk;
			if (data.endsWith('foobar')) break;
		}
		assert(0 == data.indexOf('HTTP/1.1 200 Connection established\r\n'));
		target.close();
	});

	describe('URL length validation', () => {
		it('should reject HTTP requests with excessively long URLs', async () => {
			const socket = net.connect({ port: +proxyUrl.port });
			await once(socket, 'connect');

			const longHost = 'a'.repeat(5000);
			socket.write(
				`GET http://${longHost}/ HTTP/1.1\r\n` +
					`Host: ${longHost}\r\n` +
					'\r\n'
			);

			socket.setEncoding('utf8');
			const [data] = await once(socket, 'data');
			assert(0 == data.indexOf('HTTP/1.1 414'));
			socket.destroy();
		});

		it('should reject CONNECT requests with excessively long URLs', async () => {
			const socket = net.connect({ port: +proxyUrl.port });
			await once(socket, 'connect');

			const longHost = 'a'.repeat(5000);
			socket.write(
				`CONNECT ${longHost}:443 HTTP/1.1\r\n` +
					`Host: ${longHost}:443\r\n` +
					'\r\n'
			);

			socket.setEncoding('utf8');
			const [data] = await once(socket, 'data');
			assert(0 == data.indexOf('HTTP/1.1 414'));
			socket.destroy();
		});
	});

	describe('authentication', () => {
		beforeAll(() => {
			delete proxy.authenticate;
		});

		it('should invoke the `server.authenticate()` function when set', async () => {
			const auth = 'Basic Zm9vOmJhcg==';

			const authPromise = new Promise<void>((resolve) => {
				proxy.authenticate = (req) => {
					assert(auth === req.headers['proxy-authorization']);
					socket.destroy();
					resolve();
					return true;
				};
			});

			const socket = net.connect({ port: +proxyUrl.port });
			await once(socket, 'connect');
			socket.write(
				'GET / HTTP/1.1\r\n' +
					'Host: foo.com\r\n' +
					'Proxy-Authorization: ' +
					auth +
					'\r\n' +
					'\r\n'
			);

			await authPromise;
		});

		it('should provide the HTTP client with a 407 response status code', async () => {
			// reject everything
			proxy.authenticate = () => false;

			const socket = net.connect({ port: +proxyUrl.port });
			await once(socket, 'connect');

			socket.write('GET / HTTP/1.1\r\nHost: foo.com\r\n\r\n');

			socket.setEncoding('utf8');
			const [data] = await once(socket, 'data');
			assert(0 == data.indexOf('HTTP/1.1 407'));
			socket.destroy();
		});

		describe('Negotiate', () => {
			afterEach(() => {
				delete proxy.authenticate;
				delete proxy.proxyAuthenticate;
			});

			it.each([
				['GET http://foo.com/ HTTP/1.1\r\nHost: foo.com'],
				['CONNECT 127.0.0.1:80 HTTP/1.1'],
			])(
				'should not accept an unverified Negotiate token with `authenticate = "negotiate"` (%s)',
				async (requestLine) => {
					proxy.authenticate = 'negotiate';

					const socket = net.connect({ port: +proxyUrl.port });
					await once(socket, 'connect');
					socket.write(
						`${requestLine}\r\nProxy-Authorization: Negotiate x\r\n\r\n`
					);
					socket.setEncoding('utf8');
					const [data] = await once(socket, 'data');
					socket.destroy();
					assert.equal(
						data.split('\r\n')[0],
						'HTTP/1.1 407 Proxy Authentication Required'
					);
					assert.match(
						data,
						/\r\nProxy-Authenticate: Negotiate\r\n/i
					);
				}
			);

			it('should send the `proxyAuthenticate` challenge with a 407 response', async () => {
				let authHeader: string | undefined;
				proxy.proxyAuthenticate = 'Negotiate';
				proxy.authenticate = (req) => {
					authHeader = req.headers['proxy-authorization'];
					return false;
				};

				const socket = net.connect({ port: +proxyUrl.port });
				await once(socket, 'connect');
				socket.write(
					'CONNECT 127.0.0.1:80 HTTP/1.1\r\nProxy-Authorization: Negotiate dG9rZW4=\r\n\r\n'
				);
				socket.setEncoding('utf8');
				const [data] = await once(socket, 'data');
				socket.destroy();
				assert.equal(authHeader, 'Negotiate dG9rZW4=');
				assert(0 == data.indexOf('HTTP/1.1 407'));
				assert.match(data, /\r\nProxy-Authenticate: Negotiate\r\n/i);
			});

			it('should default to a Basic challenge', async () => {
				proxy.authenticate = () => false;

				const socket = net.connect({ port: +proxyUrl.port });
				await once(socket, 'connect');
				socket.write(
					'GET http://foo.com/ HTTP/1.1\r\nHost: foo.com\r\n\r\n'
				);
				socket.setEncoding('utf8');
				const [data] = await once(socket, 'data');
				socket.destroy();
				assert.match(
					data,
					/\r\nProxy-Authenticate: Basic realm="proxy"\r\n/i
				);
			});
		});

		it("should close the socket after a CONNECT request's 407 response status code", async () => {
			// reject everything
			proxy.authenticate = () => false;

			const socket = net.connect({ port: +proxyUrl.port });
			await once(socket, 'connect');
			socket.write('CONNECT 127.0.0.1:80 HTTP/1.1\r\n\r\n');
			socket.setEncoding('utf8');
			const [data] = await once(socket, 'data');
			assert(0 == data.indexOf('HTTP/1.1 407'));
		});
	});
});
