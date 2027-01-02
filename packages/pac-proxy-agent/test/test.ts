import { createRequire } from 'module';
// Polyfill `util.isError` which was removed from Node.js but is
// used by the `socksv5` test dependency.
const _require = createRequire(import.meta.url);
const util = _require('util');
if (typeof util.isError !== 'function') {
	util.isError = (e: unknown) => e instanceof Error;
}
import assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import * as https from 'https';
import { URL } from 'url';
import { vi } from 'vitest';
import { once } from 'events';
// @ts-expect-error no types
import socks from 'socksv5';
import { listen } from 'async-listen';
import { ProxyServer, createProxy } from 'proxy';
import { req, json } from 'agent-base';
import { PacProxyAgent, sanitizeProxyResultCredentials } from '../src';

const sslOptions = {
	key: fs.readFileSync(`${__dirname}/ssl-cert-snakeoil.key`),
	cert: fs.readFileSync(`${__dirname}/ssl-cert-snakeoil.pem`),
};

describe('PacProxyAgent', () => {
	// target servers
	let httpServer: http.Server;
	let httpServerUrl: URL;
	let httpsServer: https.Server;
	let httpsServerUrl: URL;

	// proxy servers
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let socksServer: any;
	let socksServerUrl: URL;
	let proxyServer: ProxyServer;
	let proxyServerUrl: URL;
	let proxyHttpsServer: ProxyServer;
	let proxyHttpsServerUrl: URL;

	beforeAll(async () => {
		// setup target HTTP server
		httpServer = http.createServer();
		httpServerUrl = await listen(httpServer);
	});

	beforeAll(async () => {
		// setup target SSL HTTPS server
		httpsServer = https.createServer(sslOptions);
		httpsServerUrl = await listen(httpsServer);
	});

	beforeAll(async () => {
		// setup SOCKS proxy server
		// @ts-expect-error no types for `socksv5`
		socksServer = socks.createServer(function (_info, accept) {
			accept();
		});
		await listen(socksServer);
		const port = socksServer.address().port;
		socksServerUrl = new URL(`socks://127.0.0.1:${port}`);
		socksServer.useAuth(socks.auth.None());
	});

	beforeAll(async () => {
		// setup HTTP proxy server
		proxyServer = createProxy();
		proxyServerUrl = await listen(proxyServer);
	});

	beforeAll(async () => {
		// setup SSL HTTPS proxy server
		proxyHttpsServer = createProxy(https.createServer(sslOptions));
		proxyHttpsServerUrl = await listen(proxyHttpsServer);
	});

	afterAll(() => {
		socksServer.close();
		httpServer.close();
		httpsServer.close();
		proxyServer.close();
		proxyHttpsServer.close();
	});

	beforeEach(() => {
		httpServer.removeAllListeners('request');
		httpsServer.removeAllListeners('request');
	});

	it('should allow a `sandbox` to be passed in', async () => {
		//this.slow(1000);

		function FindProxyForURL() {
			// @ts-expect-error `bar()` is passed in via `sandbox`
			throw new Error(foo() + bar());
		}

		function foo() {
			return 'hi';
		}

		function asyncBar() {
			return new Promise((r) => r('fooooo'));
		}
		asyncBar.async = true;

		const agent = new PacProxyAgent(
			`data:,${encodeURIComponent(FindProxyForURL.toString())}`,
			{
				sandbox: {
					foo,
					bar: asyncBar,
				},
			}
		);

		let err: Error | undefined;
		try {
			await req(httpServerUrl, { agent });
		} catch (_err) {
			err = _err as Error;
		}
		assert(err);
		assert.equal(err.message, 'hifooooo');
	});

	describe('constructor', () => {
		it('should accept a "string" proxy argument', () => {
			const agent = new PacProxyAgent('pac+ftp://example.com/proxy.pac');
			assert.equal('ftp://example.com/proxy.pac', agent.uri.href);
		});
		it('should accept a `URL` instance proxy argument', () => {
			const agent = new PacProxyAgent(
				new URL('pac+ftp://example.com/proxy.pac')
			);
			assert.equal('ftp://example.com/proxy.pac', agent.uri.href);
		});
	});

	describe('getResolver', () => {
		it('should allow lookups without connecting', async () => {
			function FindProxyForURL() {
				return 'PROXY http-proxy.example.org:443;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString()
			)}`;
			const agent = new PacProxyAgent(uri);

			const resolver = await agent.getResolver();
			const proxy = await resolver('https://example.com/test');
			assert.equal(proxy, 'PROXY http-proxy.example.org:443;');
		});

		it('should keep working after a PAC file reload fails to compile', async () => {
			const valid = 'function FindProxyForURL() { return "DIRECT"; }';
			let body = valid;
			httpServer.on('request', (_req, res) => res.end(body));
			const agent = new PacProxyAgent(
				`pac+${new URL('/proxy.pac', httpServerUrl)}`
			);

			let resolver = await agent.getResolver();
			assert.equal(await resolver('http://example.com/'), 'DIRECT');

			// e.g. a captive portal answering with a login page
			body = '<html><body>Please log in</body></html>';
			await assert.rejects(agent.getResolver());

			body = valid;
			resolver = await agent.getResolver();
			assert.equal(await resolver('http://example.com/'), 'DIRECT');
		});
	});

	describe('evaluation timeout', () => {
		// Make time pass quickly: every `Date.now()` call advances it by one
		// second, so the 10 second timeout is reached after a few checks
		beforeEach(() => {
			const now = Date.now();
			let calls = 0;
			vi.spyOn(Date, 'now').mockImplementation(
				() => now + calls++ * 1000
			);
		});

		afterEach(() => {
			vi.restoreAllMocks();
		});

		it('should interrupt an endless loop in `FindProxyForURL()`', async () => {
			function FindProxyForURL(url: string, host: string) {
				if (host === 'loop.example.com') {
					for (;;);
				}
				return 'PROXY proxy.example.com:8080';
			}

			const agent = new PacProxyAgent(
				`data:,${encodeURIComponent(FindProxyForURL.toString())}`
			);

			await assert.rejects(
				(async () => {
					await req('http://loop.example.com/', { agent });
				})(),
				/PAC file evaluation was interrupted after running for more than 10000ms/
			);

			// The same resolver still works afterwards
			const resolver = await agent.getResolver();
			assert.equal(
				await resolver('http://example.com/'),
				'PROXY proxy.example.com:8080'
			);
		});

		it('should interrupt an endless loop after an async sandbox function', async () => {
			function FindProxyForURL(url: string, host: string) {
				// @ts-expect-error `bar()` is passed in via `sandbox`
				bar();
				if (host === 'loop.example.com') {
					for (;;);
				}
				return 'PROXY proxy.example.com:8080';
			}

			function asyncBar() {
				return Promise.resolve('bar');
			}
			asyncBar.async = true;

			const agent = new PacProxyAgent(
				`data:,${encodeURIComponent(FindProxyForURL.toString())}`,
				{ sandbox: { bar: asyncBar } }
			);

			const resolver = await agent.getResolver();
			await assert.rejects(
				resolver('http://loop.example.com/'),
				/interrupted/
			);
			assert.equal(
				await resolver('http://example.com/'),
				'PROXY proxy.example.com:8080'
			);
		});

		it('should interrupt an endless loop in the PAC file body', async () => {
			const agent = new PacProxyAgent(
				`data:,${encodeURIComponent(
					'for (;;); function FindProxyForURL() { return "DIRECT"; }'
				)}`
			);

			await assert.rejects(
				agent.getResolver(),
				/PAC file evaluation was interrupted after running for more than 10000ms/
			);
		});
	});

	describe('PAC proxy targets', () => {
		it.each([
			'PROXY user:pass@localhost:8080',
			'HTTPS user:pass@localhost:8443',
			'HTTP localhost:8080/path',
			'SOCKS localhost:1080?query',
			'SOCKS4 localhost:1080#fragment',
			'SOCKS5 localhost:1080 extra',
			'PROXY localhost:0',
			'PROXY localhost:65536',
			'PROXY localhost:abc',
			'PROXY [:::1]:80',
			'PROXY 999.0.0.1:80',
		])('rejects %s before connecting', async (directive) => {
			const code = `function FindProxyForURL() { return "${directive}"; }`;
			const agent = new PacProxyAgent(
				`data:,${encodeURIComponent(code)}`
			);
			const request = req(httpServerUrl, { agent });
			const onProxy = vi.fn();
			request.on('proxy', onProxy);
			await assert.rejects(async () => {
				await request;
			}, /Failed to establish/);
			assert.equal(
				onProxy.mock.calls[0][0].error.message,
				'Invalid PAC proxy target'
			);
		});

		it.each(['pacFetchOptions', 'top-level'])(
			'isolates %s headers from the proxy',
			async (source) => {
				let pacHeaders: http.IncomingHttpHeaders | undefined;
				const pac = http.createServer((request, response) => {
					pacHeaders = request.headers;
					response.end(
						`function FindProxyForURL() { return "PROXY ${httpServerUrl.host}"; }`
					);
				});
				const uri = await listen(pac);
				try {
					httpServer.once('request', (request, response) => {
						response.end(JSON.stringify(request.headers));
					});
					const headers = { Authorization: 'Bearer pac-only' };
					const agent = new PacProxyAgent(uri.href, {
						...(source === 'pacFetchOptions'
							? { pacFetchOptions: { headers } }
							: { headers }),
						proxyConnectOptions:
							source === 'top-level'
								? undefined
								: {
										headers: { 'X-Proxy': 'proxy-only' },
								  },
					});
					const received = await json(
						await req('http://example.test/', { agent })
					);
					assert.equal(pacHeaders?.authorization, 'Bearer pac-only');
					assert.equal(pacHeaders?.['x-proxy'], undefined);
					assert.equal(received.authorization, undefined);
					assert.equal(
						received['x-proxy'],
						source === 'top-level' ? undefined : 'proxy-only'
					);
				} finally {
					pac.close();
				}
			}
		);
	});

	describe('"http" module', () => {
		it('should work over an HTTP proxy', async () => {
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'PROXY localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace('PORT', proxyServerUrl.port)
			)}`;
			const agent = new PacProxyAgent(uri);

			const res = await req(new URL('/test', httpServerUrl), { agent });
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
			assert('via' in data);
		});

		it('should work over an HTTPS proxy', async () => {
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'HTTPS localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace(
					'PORT',
					proxyHttpsServerUrl.port
				)
			)}`;
			const agent = new PacProxyAgent(uri, { rejectUnauthorized: false });

			const res = await req(new URL('/test', httpServerUrl), { agent });
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
			assert('via' in data);
		});

		it('should work over an HTTP proxy for WebSockets', async () => {
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'PROXY localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace('PORT', proxyServerUrl.port)
			)}`;
			const agent = new PacProxyAgent(uri);

			const res = await req(new URL('/test', httpServerUrl), {
				agent,
				headers: { upgrade: 'websocket' },
			});
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
			assert(!('via' in data)); // Used CONNECT rather than plain HTTP proxy
			assert.equal(data.upgrade, 'websocket');
		});

		it('should work over a SOCKS proxy', async () => {
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'SOCKS localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace('PORT', socksServerUrl.port)
			)}`;
			const agent = new PacProxyAgent(uri);

			const res = await req(new URL('/test', httpServerUrl), { agent });
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
		});

		it('should fall back to the next proxy after one fails', async () => {
			let gotReq = false;
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
				gotReq = true;
			});

			function FindProxyForURL() {
				return 'SOCKS bad-domain:8080; HTTP bad-domain:8080; HTTPS bad-domain:8080; DIRECT;';
			}

			const uri = `data:,${encodeURIComponent(String(FindProxyForURL))}`;
			const agent = new PacProxyAgent(uri);

			const r = req(new URL('/test', httpServerUrl), { agent });

			let proxyCount = 0;
			r.on('proxy', function ({ proxy, error, socket }) {
				proxyCount++;
				if (proxy === 'DIRECT') {
					assert(socket);
				} else {
					assert(error);
				}
			});

			const res = await r;
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
			assert.equal(proxyCount, 4);
			assert(gotReq);
		}, 10000); // This test is slow on Windows :/

		it('should support `fallbackToDirect` option', async () => {
			let gotReq = false;
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
				gotReq = true;
			});

			function FindProxyForURL() {
				return 'SOCKS 127.0.0.1:4';
			}

			const uri = `data:,${encodeURIComponent(String(FindProxyForURL))}`;
			const agent = new PacProxyAgent(uri, { fallbackToDirect: true });

			const res = await req(new URL('/test', httpServerUrl), { agent });
			const data = await json(res);
			assert.equal(httpServerUrl.host, data.host);
			assert(gotReq);
		}, 10000); // This test is slow on Windows :/
	});

	describe('FindProxyForURL() arguments', () => {
		it('should include a non-default port in the URL', async () => {
			let pacUrl = '';
			function FindProxyForURL(url: string) {
				// @ts-expect-error `record()` is passed in via `sandbox`
				record(url);
				return 'PROXY 127.0.0.1:1';
			}

			const uri = `data:,${encodeURIComponent(String(FindProxyForURL))}`;
			const agent = new PacProxyAgent(uri, {
				sandbox: {
					record(url: string) {
						pacUrl = url;
					},
				},
			});

			// The PAC script only sees the URL, so the request itself
			// is not expected to get anywhere
			const r = http.get('http://intended.example:8080/test', { agent });
			await once(r, 'error');
			assert.equal(pacUrl, 'http://intended.example:8080/test');
		});

		it('should append an origin-form request path to the host as-is', async () => {
			httpServer.once('request', function (req, res) {
				res.end(JSON.stringify({ url: req.url }));
			});

			let args: string[] = [];
			function FindProxyForURL(url: string, host: string) {
				// @ts-expect-error `record()` is passed in via `sandbox`
				record(url, host);
				return 'DIRECT';
			}

			const uri = `data:,${encodeURIComponent(String(FindProxyForURL))}`;
			const agent = new PacProxyAgent(uri, {
				sandbox: {
					record(url: string, host: string) {
						args = [url, host];
					},
				},
			});

			const path = '//other.example/x';
			const r = http.get({
				host: '127.0.0.1',
				port: httpServerUrl.port,
				path,
				agent,
			});
			const [res] = await once(r, 'response');
			const data = await json(res);
			assert.equal(data.url, path);
			const [url, host] = args;
			assert.equal(host, '127.0.0.1');
			assert.equal(new URL(url).hostname, '127.0.0.1');
			assert.equal(new URL(url).pathname, path);
		});
	});

	describe('"https" module', () => {
		it('should work over an HTTP proxy', async () => {
			httpsServer.once('request', function (req, res) {
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'PROXY localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace('PORT', proxyServerUrl.port)
			)}`;
			const agent = new PacProxyAgent(uri);

			const res = await req(new URL('/test', httpsServerUrl), {
				agent,
				rejectUnauthorized: false,
			});
			const data = await json(res);
			assert.equal(httpsServerUrl.host, data.host);
		});

		it('should work over an HTTPS proxy', async () => {
			let gotReq = false;
			httpsServer.once('request', function (req, res) {
				gotReq = true;
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'HTTPS localhost:PORT;';
			}

			const uri = `pac+data:,${encodeURIComponent(
				FindProxyForURL.toString().replace(
					'PORT',
					proxyHttpsServerUrl.port
				)
			)}`;
			const agent = new PacProxyAgent(uri, {
				rejectUnauthorized: false,
			});

			const res = await req(new URL('/test', httpsServerUrl), {
				agent,
				rejectUnauthorized: false,
			});
			const data = await json(res);
			assert.equal(httpsServerUrl.host, data.host);
			assert(gotReq);
		});

		it('should work over a SOCKS proxy', async () => {
			let gotReq = false;
			httpsServer.once('request', function (req, res) {
				gotReq = true;
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'SOCKS localhost:PORT;';
			}

			const uri = `data:,${encodeURIComponent(
				FindProxyForURL.toString().replace('PORT', socksServerUrl.port)
			)}`;
			const agent = new PacProxyAgent(uri);

			const res = await req(new URL('/test', httpsServerUrl), {
				agent,
				rejectUnauthorized: false,
			});
			const data = await json(res);
			assert.equal(httpsServerUrl.host, data.host);
			assert(gotReq);
		});

		it('should fall back to the next proxy after one fails', async () => {
			let gotReq = false;
			httpsServer.once('request', function (req, res) {
				gotReq = true;
				res.end(JSON.stringify(req.headers));
			});

			function FindProxyForURL() {
				return 'SOCKS bad-domain:8080; HTTP bad-domain:8080; HTTPS bad-domain:8080; DIRECT;';
			}

			const uri = `data:,${encodeURIComponent(String(FindProxyForURL))}`;
			const agent = new PacProxyAgent(uri);
			const r = req(new URL('/test', httpsServerUrl), {
				agent,
				rejectUnauthorized: false,
			});

			let proxyCount = 0;
			r.on('proxy', function ({ proxy, error, socket }) {
				proxyCount++;
				if (proxy === 'DIRECT') {
					assert(socket);
				} else {
					assert(error);
				}
			});

			const res = await r;
			const data = await json(res);
			assert.equal(httpsServerUrl.host, data.host);
			assert.equal(proxyCount, 4);
			assert(gotReq);
		}, 10000); // This test is slow on Windows :/
	});
});

describe('sanitizeProxyResultCredentials()', () => {
	it('should return empty string for undefined', () => {
		assert.equal(sanitizeProxyResultCredentials(undefined), '');
	});

	it('should return empty string for empty string', () => {
		assert.equal(sanitizeProxyResultCredentials(''), '');
	});

	it('should not modify DIRECT', () => {
		assert.equal(sanitizeProxyResultCredentials('DIRECT'), 'DIRECT');
	});

	it('should not modify proxy without credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('PROXY host:8080'),
			'PROXY host:8080'
		);
	});

	it('should sanitize PROXY with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('PROXY user:pass@host:8080'),
			'PROXY <credentials>@host:8080'
		);
	});

	it('should sanitize HTTPS with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('HTTPS user:pass@host:8080'),
			'HTTPS <credentials>@host:8080'
		);
	});

	it('should sanitize HTTP with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('HTTP user:pass@host:8080'),
			'HTTP <credentials>@host:8080'
		);
	});

	it('should sanitize SOCKS with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('SOCKS user:pass@host:1080'),
			'SOCKS <credentials>@host:1080'
		);
	});

	it('should sanitize SOCKS4 with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('SOCKS4 user:pass@host:1080'),
			'SOCKS4 <credentials>@host:1080'
		);
	});

	it('should sanitize SOCKS5 with credentials', () => {
		assert.equal(
			sanitizeProxyResultCredentials('SOCKS5 user:pass@host:1080'),
			'SOCKS5 <credentials>@host:1080'
		);
	});

	it('should sanitize multiple proxies in a result', () => {
		assert.equal(
			sanitizeProxyResultCredentials(
				'PROXY user:pass@host1:8080; HTTPS admin:secret@host2:443; DIRECT'
			),
			'PROXY <credentials>@host1:8080; HTTPS <credentials>@host2:443; DIRECT'
		);
	});

	it('should be case-insensitive', () => {
		assert.equal(
			sanitizeProxyResultCredentials('proxy user:pass@host:8080'),
			'proxy <credentials>@host:8080'
		);
	});
});
