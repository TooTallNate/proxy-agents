import * as net from 'net';
import * as tls from 'tls';
import * as http from 'http';
import assert from 'assert';
import createDebug from 'debug';
import { Agent, AgentConnectOpts } from 'agent-base';
import { URL } from 'url';
import { parseProxyResponse, ConnectResponse } from './parse-proxy-response.js';
import type { OutgoingHttpHeaders } from 'http';
import {
	createNegotiateAuth,
	type OnProxyAuthCallback,
	type ProxyAuthResponse,
} from 'proxy-agent-negotiate';

export type { OnProxyAuthCallback, ProxyAuthResponse };

const debug = createDebug('https-proxy-agent');

const setServernameFromNonIpHost = <
	T extends { host?: string; servername?: string }
>(
	options: T
) => {
	if (
		options.servername === undefined &&
		options.host &&
		!net.isIP(options.host)
	) {
		return {
			...options,
			servername: options.host,
		};
	}
	return options;
};

// The TLS options that Node.js's `https.Agent` takes into account when it
// pools sockets (see `getName()` in `lib/https.js`), minus `servername`, which
// in the constructor options is meant for the proxy server. These options from
// the constructor also apply to the TLS connection to the target server.
const TARGET_TLS_OPTIONS = [
	'ca',
	'cert',
	'ciphers',
	'clientCertEngine',
	'crl',
	'dhparam',
	'ecdhCurve',
	'honorCipherOrder',
	'key',
	'maxVersion',
	'minVersion',
	'passphrase',
	'pfx',
	'privateKeyEngine',
	'privateKeyIdentifier',
	'rejectUnauthorized',
	'secureOptions',
	'secureProtocol',
	'sessionIdContext',
	'sigalgs',
] as const;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type Protocol<T> = T extends `${infer Protocol}:${infer _}` ? Protocol : never;

type ConnectOptsMap = {
	http: Omit<net.TcpNetConnectOpts, 'host' | 'port'>;
	https: Omit<tls.ConnectionOptions, 'host' | 'port'>;
};

type ConnectOpts<T> = {
	[P in keyof ConnectOptsMap]: Protocol<T> extends P
		? ConnectOptsMap[P]
		: never;
}[keyof ConnectOptsMap];

export type HttpsProxyAgentOptions<T> = ConnectOpts<T> &
	http.AgentOptions & {
		headers?: OutgoingHttpHeaders | (() => OutgoingHttpHeaders);
		onProxyAuth?: OnProxyAuthCallback;
		negotiate?: boolean;
	};

/**
 * The `HttpsProxyAgent` implements an HTTP Agent subclass that connects to
 * the specified "HTTP(s) proxy server" in order to proxy HTTPS requests.
 *
 * Outgoing HTTP requests are first tunneled through the proxy server using the
 * `CONNECT` HTTP request method to establish a connection to the proxy server,
 * and then the proxy server connects to the destination target and issues the
 * HTTP request from the proxy server.
 *
 * `https:` requests have their socket connection upgraded to TLS once
 * the connection to the proxy server has been established.
 */
export class HttpsProxyAgent<Uri extends string> extends Agent {
	static protocols = ['http', 'https'] as const;

	readonly proxy: URL;
	proxyHeaders: OutgoingHttpHeaders | (() => OutgoingHttpHeaders);
	connectOpts: net.TcpNetConnectOpts & tls.ConnectionOptions;
	onProxyAuth?: OnProxyAuthCallback;
	private targetTlsOpts: tls.ConnectionOptions;

	constructor(proxy: Uri | URL, opts?: HttpsProxyAgentOptions<Uri>) {
		super(opts);
		this.options = { path: undefined };
		if (opts?.timeout !== undefined) {
			// Let Node.js apply the timeout to the socket once the tunnel is up,
			// like it does for the sockets of a regular `http.Agent`.
			this.options.timeout = opts.timeout;
		}
		this.targetTlsOpts = {};
		if (opts) {
			const tlsOpts = opts as tls.ConnectionOptions;
			for (const name of TARGET_TLS_OPTIONS) {
				if (tlsOpts[name] !== undefined) {
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					(this.targetTlsOpts as any)[name] = tlsOpts[name];
				}
			}
		}
		this.proxy = typeof proxy === 'string' ? new URL(proxy) : proxy;
		this.proxyHeaders = opts?.headers ?? {};
		debug('Creating new HttpsProxyAgent instance: %o', this.proxy.href);

		if (opts?.negotiate) {
			this.onProxyAuth = createNegotiateAuth();
		} else if (opts?.onProxyAuth) {
			this.onProxyAuth = opts.onProxyAuth;
		}

		// Trim off the brackets from IPv6 addresses
		const host = (this.proxy.hostname || this.proxy.host).replace(
			/^\[|\]$/g,
			''
		);
		const port = this.proxy.port
			? parseInt(this.proxy.port, 10)
			: this.proxy.protocol === 'https:'
			? 443
			: 80;
		this.connectOpts = {
			// Attempt to negotiate http/1.1 for proxy servers that support http/2
			ALPNProtocols: ['http/1.1'],
			...(opts
				? omit(opts, 'headers', 'onProxyAuth', 'negotiate')
				: null),
			host,
			port,
		};
	}

	/**
	 * Called when the node-core HTTP client library is creating a
	 * new HTTP request.
	 */
	async connect(
		req: http.ClientRequest,
		opts: AgentConnectOpts
	): Promise<net.Socket> {
		const { proxy } = this;

		if (!opts.host) {
			throw new TypeError('No "host" provided');
		}

		// Create a socket connection to the proxy server.
		let socket: net.Socket;
		if (proxy.protocol === 'https:') {
			debug('Creating `tls.Socket`: %o', this.connectOpts);
			socket = tls.connect(setServernameFromNonIpHost(this.connectOpts));
		} else {
			debug('Creating `net.Socket`: %o', this.connectOpts);
			socket = net.connect(this.connectOpts);
		}

		const headers: OutgoingHttpHeaders =
			typeof this.proxyHeaders === 'function'
				? this.proxyHeaders()
				: { ...this.proxyHeaders };
		const host = net.isIPv6(opts.host) ? `[${opts.host}]` : opts.host;
		let payload = `CONNECT ${host}:${opts.port} HTTP/1.1\r\n`;

		// Inject the `Proxy-Authorization` header if necessary.
		if (proxy.username || proxy.password) {
			const auth = `${decodeURIComponent(
				proxy.username
			)}:${decodeURIComponent(proxy.password)}`;
			headers['Proxy-Authorization'] = `Basic ${Buffer.from(
				auth
			).toString('base64')}`;
		}

		headers.Host = `${host}:${opts.port}`;

		if (!headers['Proxy-Connection']) {
			headers['Proxy-Connection'] = this.keepAlive
				? 'Keep-Alive'
				: 'close';
		}
		for (const name of Object.keys(headers)) {
			payload += `${name}: ${headers[name]}\r\n`;
		}

		const proxyResponsePromise = parseProxyResponse(socket);
		const removeTimeoutListener = destroyOnTimeout(socket);

		socket.write(`${payload}\r\n`);

		const { connect, buffered } = await proxyResponsePromise.finally(
			removeTimeoutListener
		);
		req.emit('proxyConnect', connect);
		this.emit('proxyConnect', connect, req);
		req.emit('proxy', { proxy: this.proxy.href, socket });

		if (connect.statusCode === 200) {
			req.once('socket', resume);
			unshiftRemainder(socket, buffered);

			if (opts.secureEndpoint) {
				// The proxy is connecting to a TLS server, so upgrade
				// this socket connection to a TLS connection.
				debug('Upgrading socket connection to TLS');
				return moveTimeout(
					socket,
					tls.connect(this.targetTlsConnectOpts(opts, socket))
				);
			}

			return socket;
		}

		// Handle 407 Proxy Authentication Required
		if (connect.statusCode === 407 && this.onProxyAuth) {
			debug('Got 407 response, invoking onProxyAuth callback');
			socket.destroy();

			const proxyAuthenticate =
				connect.headers['proxy-authenticate'] || '';
			const scheme = Array.isArray(proxyAuthenticate)
				? proxyAuthenticate[0].split(/\s/)[0]
				: proxyAuthenticate.split(/\s/)[0];

			const authResponse = await this.onProxyAuth({
				response: connect,
				scheme,
			});

			// Retry with the auth headers
			return this._connectWithAuth(req, opts, authResponse.headers);
		}

		// Only an error response can be passed on to the HTTP client below.
		// For an `https:` target, the client expects a response from the
		// target server over TLS, so replaying anything else (a redirect, a
		// 2xx, or a 1xx followed by another response) would let the proxy
		// answer in place of the server, without a certificate check.
		if (opts.secureEndpoint && !isErrorStatus(connect.statusCode)) {
			socket.destroy();
			throw new Error(
				`Unexpected proxy CONNECT response status: ${connect.statusCode}`
			);
		}

		// Some other status code that's not 200... need to re-play the HTTP
		// header "data" events onto the socket once the HTTP machinery is
		// attached so that the node core `http` can parse and handle the
		// error status code.

		// Close the original socket, and a new "fake" socket is returned
		// instead, so that the proxy doesn't get the HTTP request
		// written to it (which may contain `Authorization` headers or other
		// sensitive data).
		//
		// See: https://hackerone.com/reports/541502
		socket.destroy();

		const fakeSocket = new net.Socket({ writable: false });
		fakeSocket.readable = true;

		// Need to wait for the "socket" event to re-play the "data" events.
		req.once('socket', (s: net.Socket) => {
			debug('Replaying proxy buffer for failed request');
			assert(s.listenerCount('data') > 0);

			// Replay the "buffered" Buffer onto the fake `socket`, since at
			// this point the HTTP module machinery has been hooked up for
			// the user.
			s.push(buffered);
			s.push(null);
		});

		return fakeSocket;
	}

	/**
	 * Options for upgrading the tunnel to the target server to TLS. The TLS
	 * options given to the constructor apply, and per-request options take
	 * precedence over them.
	 */
	private targetTlsConnectOpts(
		opts: AgentConnectOpts,
		socket: net.Socket
	): tls.ConnectionOptions {
		const tlsOpts: Record<string, unknown> = { ...this.targetTlsOpts };
		for (const [name, value] of Object.entries(
			setServernameFromNonIpHost(opts)
		)) {
			if (name !== 'path' && name !== 'port' && value !== undefined) {
				tlsOpts[name] = value;
			}
		}
		tlsOpts.socket = socket;
		return tlsOpts;
	}

	/**
	 * Retry a CONNECT request with additional auth headers.
	 */
	private async _connectWithAuth(
		req: http.ClientRequest,
		opts: AgentConnectOpts,
		authHeaders: OutgoingHttpHeaders
	): Promise<net.Socket> {
		const { proxy } = this;

		let socket: net.Socket;
		if (proxy.protocol === 'https:') {
			socket = tls.connect(setServernameFromNonIpHost(this.connectOpts));
		} else {
			socket = net.connect(this.connectOpts);
		}

		const headers: OutgoingHttpHeaders =
			typeof this.proxyHeaders === 'function'
				? this.proxyHeaders()
				: { ...this.proxyHeaders };
		const host = net.isIPv6(opts.host!) ? `[${opts.host}]` : opts.host!;
		let payload = `CONNECT ${host}:${opts.port} HTTP/1.1\r\n`;

		if (proxy.username || proxy.password) {
			const auth = `${decodeURIComponent(
				proxy.username
			)}:${decodeURIComponent(proxy.password)}`;
			headers['Proxy-Authorization'] = `Basic ${Buffer.from(
				auth
			).toString('base64')}`;
		}

		// Merge auth headers (overrides existing)
		Object.assign(headers, authHeaders);

		headers.Host = `${host}:${opts.port}`;

		if (!headers['Proxy-Connection']) {
			headers['Proxy-Connection'] = this.keepAlive
				? 'Keep-Alive'
				: 'close';
		}
		for (const name of Object.keys(headers)) {
			payload += `${name}: ${headers[name]}\r\n`;
		}

		const proxyResponsePromise = parseProxyResponse(socket);
		const removeTimeoutListener = destroyOnTimeout(socket);
		socket.write(`${payload}\r\n`);

		const { connect, buffered } = await proxyResponsePromise.finally(
			removeTimeoutListener
		);
		req.emit('proxyConnect', connect);
		this.emit('proxyConnect', connect, req);

		if (connect.statusCode === 200) {
			req.once('socket', resume);
			unshiftRemainder(socket, buffered);

			if (opts.secureEndpoint) {
				debug('Upgrading socket connection to TLS');
				return moveTimeout(
					socket,
					tls.connect(this.targetTlsConnectOpts(opts, socket))
				);
			}

			return socket;
		}

		// If still not 200, throw
		socket.destroy();
		throw new Error(
			`Proxy authentication failed with status ${connect.statusCode} after retry`
		);
	}
}

function isErrorStatus(statusCode: number): boolean {
	return statusCode >= 400 && statusCode <= 599;
}

// Bytes that arrived in the same read as the CONNECT response headers were
// already consumed by parseProxyResponse(). Put the bytes after the header
// terminator back so the tunneled stream still sees them.
function unshiftRemainder(socket: net.Socket, buffered: Buffer): void {
	const endOfHeaders = buffered.indexOf('\r\n\r\n');
	if (endOfHeaders === -1) {
		return;
	}
	const remainder = buffered.subarray(endOfHeaders + 4);
	if (remainder.length > 0) {
		socket.unshift(remainder);
	}
}

// A `timeout` option is passed on to `net.connect()` or `tls.connect()`, which
// only emits "timeout" on the socket. Nothing else listens for it until the
// socket is handed to the HTTP client, so destroy the socket if it times out
// while waiting for the CONNECT response. Returns a function that removes the
// listener again.
function destroyOnTimeout(socket: net.Socket): () => void {
	function ontimeout() {
		debug('Proxy connection timed out');
		socket.destroy(new Error('Proxy connection timed out'));
	}
	socket.once('timeout', ontimeout);
	return () => socket.removeListener('timeout', ontimeout);
}

// The HTTP client gets the TLS socket, so the idle timeout set on the
// underlying proxy socket has to move to the TLS socket for its "timeout"
// event to reach the request.
function moveTimeout(
	socket: net.Socket,
	tlsSocket: tls.TLSSocket
): tls.TLSSocket {
	if (socket.timeout) {
		tlsSocket.setTimeout(socket.timeout);
		socket.setTimeout(0);
	}
	return tlsSocket;
}

function resume(socket: net.Socket | tls.TLSSocket): void {
	// Defer the resume so that all 'socket' event handlers have a chance
	// to attach their listeners (e.g. the HTTP client's 'data' handler)
	// before data starts flowing. Without this, buffered proxy-response
	// data can be emitted synchronously before listeners are ready.
	// See: https://github.com/nicolo-ribaudo/tc39-proposal-await-dictionary/issues/7
	setImmediate(() => {
		socket.resume();
	});
}

function omit<T extends object, K extends [...(keyof T)[]]>(
	obj: T,
	...keys: K
): {
	[K2 in Exclude<keyof T, K[number]>]: T[K2];
} {
	const ret = {} as {
		[K in keyof typeof obj]: (typeof obj)[K];
	};
	let key: keyof typeof obj;
	for (key in obj) {
		if (!keys.includes(key)) {
			ret[key] = obj[key];
		}
	}
	return ret;
}
