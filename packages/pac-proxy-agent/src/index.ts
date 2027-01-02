import * as net from 'net';
import * as tls from 'tls';
import * as http from 'http';
import * as crypto from 'crypto';
import { once } from 'events';
import createDebug from 'debug';
import { Readable } from 'stream';
import { URL } from 'url';
import { Agent, AgentConnectOpts, toBuffer } from 'agent-base';
import type { HttpProxyAgentOptions } from 'http-proxy-agent';
import type { HttpsProxyAgentOptions } from 'https-proxy-agent';
import type { SocksProxyAgentOptions } from 'socks-proxy-agent';
import {
	getUri,
	protocols as gProtocols,
	ProtocolOpts as GetUriOptions,
} from 'get-uri';
import {
	createPacResolver,
	FindProxyForURL,
	PacResolverOptions,
} from 'pac-resolver';
import { readFile } from 'fs/promises';
import { QuickJS } from 'quickjs-wasi';

const quickjsWasm = readFile(
	new URL(import.meta.resolve('quickjs-wasi/quickjs.wasm'))
);

const debug = createDebug('pac-proxy-agent');

/**
 * How long the PAC file's JavaScript may run without a break (in ms) before
 * it is interrupted. Time spent waiting on async functions like
 * `dnsResolve()` doesn't count. A PAC file never needs anywhere near this
 * long, so hitting it means the code is stuck, e.g. in an endless loop,
 * which would otherwise block the event loop forever.
 */
const PAC_EVALUATION_TIMEOUT = 10_000;

/**
 * Creates a QuickJS `interruptHandler` that interrupts the PAC file's code
 * once it has run for `PAC_EVALUATION_TIMEOUT` ms without a break.
 * QuickJS code always runs synchronously, so a run lasts until the
 * current host task yields to the microtask queue.
 */
function createInterruptHandler(): () => boolean {
	let runStart = 0;
	return () => {
		const now = Date.now();
		if (!runStart) {
			runStart = now;
			queueMicrotask(() => {
				runStart = 0;
			});
		}
		return now - runStart > PAC_EVALUATION_TIMEOUT;
	};
}

/**
 * Replaces the `InternalError: interrupted` error that QuickJS throws when
 * the interrupt handler stops the PAC file's code with a clearer one.
 */
function toEvaluationError(err: unknown): unknown {
	if (
		err instanceof Error &&
		(err.message === 'interrupted' ||
			err.message.endsWith('InternalError: interrupted'))
	) {
		return new Error(
			`PAC file evaluation was interrupted after running for more than ${PAC_EVALUATION_TIMEOUT}ms`,
			{ cause: err }
		);
	}
	return err;
}

/**
 * Sanitizes PAC proxy result strings by replacing any embedded
 * credentials (userinfo) with `<credentials>` for safe logging.
 *
 * For example, `PROXY user:pass@host:8080` becomes
 * `PROXY <credentials>@host:8080`.
 */
export function sanitizeProxyResultCredentials(
	result: string | undefined
): string {
	if (!result) {
		return '';
	}
	return String(result).replace(
		/(\b(?:PROXY|HTTPS?|SOCKS[45]?)\s+)[^\s@]+@/gi,
		'$1<credentials>@'
	);
}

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

function isValidProxyTarget(target: string): boolean {
	const match = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+):([0-9]{1,5})$/i.exec(target);
	if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) {
		return false;
	}
	const host = match[1];
	if (host.startsWith('[')) {
		return net.isIPv6(host.slice(1, -1));
	}
	// Avoid URL parsing numeric hostnames as abbreviated or non-decimal IPv4.
	const name = host.replace(/\.$/, '');
	if (/(?:^|\.)(?:[0-9]+|0x[0-9a-f]*)$/i.test(name)) {
		return net.isIPv4(host);
	}
	return (
		name.length <= 253 &&
		name
			.split('.')
			.every((label) =>
				/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)
			)
	);
}

type Protocols = keyof typeof gProtocols;

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type Protocol<T> = T extends `pac+${infer P}:${infer _}`
	? P
	: // eslint-disable-next-line @typescript-eslint/no-unused-vars
	T extends `${infer P}:${infer _}`
	? P
	: never;

export type PacProxyAgentOptions<T> = http.AgentOptions &
	PacResolverOptions &
	GetUriOptions<`${Protocol<T>}:`> &
	HttpProxyAgentOptions<''> &
	HttpsProxyAgentOptions<''> &
	SocksProxyAgentOptions & {
		fallbackToDirect?: boolean;
		/** Options used only when downloading the PAC file. */
		pacFetchOptions?: GetUriOptions<`${Protocol<T>}:`>;
		/** Proxy headers must be explicitly configured here. */
		proxyConnectOptions?: HttpProxyAgentOptions<''> &
			HttpsProxyAgentOptions<''> &
			SocksProxyAgentOptions;
	};

/**
 * The `PacProxyAgent` class.
 *
 * A few different "protocol" modes are supported (supported protocols are
 * backed by the `get-uri` module):
 *
 *   - "pac+data", "data" - refers to an embedded "data:" URI
 *   - "pac+file", "file" - refers to a local file
 *   - "pac+ftp", "ftp" - refers to a file located on an FTP server
 *   - "pac+http", "http" - refers to an HTTP endpoint
 *   - "pac+https", "https" - refers to an HTTPS endpoint
 */
export class PacProxyAgent<Uri extends string> extends Agent {
	static readonly protocols: `pac+${Protocols}`[] = [
		'pac+data',
		'pac+file',
		'pac+ftp',
		'pac+http',
		'pac+https',
	];

	uri: URL;
	opts: PacProxyAgentOptions<Uri>;
	cache?: Readable;
	resolver?: FindProxyForURL;
	resolverHash: string;
	resolverPromise?: Promise<FindProxyForURL>;
	qjs?: QuickJS;

	constructor(uri: Uri | URL, opts?: PacProxyAgentOptions<Uri>) {
		super(opts);

		// Strip the "pac+" prefix
		const uriStr = typeof uri === 'string' ? uri : uri.href;
		this.uri = new URL(uriStr.replace(/^pac\+/i, ''));

		debug('Creating PacProxyAgent with URI %o', this.uri.href);

		// @ts-expect-error Not sure why TS is complaining here…
		this.opts = { ...opts };
		this.cache = undefined;
		this.resolver = undefined;
		this.resolverHash = '';
		this.resolverPromise = undefined;

		// For `PacResolver`
		if (!this.opts.filename) {
			this.opts.filename = this.uri.href;
		}
	}

	private clearResolverPromise = (): void => {
		this.resolverPromise = undefined;
	};

	/**
	 * Loads the PAC proxy file from the source if necessary, and returns
	 * a generated `FindProxyForURL()` resolver function to use.
	 */
	getResolver(): Promise<FindProxyForURL> {
		if (!this.resolverPromise) {
			this.resolverPromise = this.loadResolver();
			this.resolverPromise.then(
				this.clearResolverPromise,
				this.clearResolverPromise
			);
		}
		return this.resolverPromise;
	}

	private async loadResolver(): Promise<FindProxyForURL> {
		try {
			// (Re)load the contents of the PAC file URI
			const [qjs, code] = await Promise.all([
				QuickJS.create({
					wasm: await quickjsWasm,
					interruptHandler: createInterruptHandler(),
				}),
				this.loadPacFile(),
			]);

			// Create a sha1 hash of the JS code
			const hash = crypto.createHash('sha1').update(code).digest('hex');

			if (this.resolver && this.resolverHash === hash) {
				debug(
					'Same sha1 hash for code - contents have not changed, reusing previous proxy resolver'
				);
				// Dispose the newly created VM since we're reusing the old resolver
				qjs.dispose();
				return this.resolver;
			}

			debug('Creating new proxy resolver instance');
			let resolver: FindProxyForURL;
			try {
				resolver = createPacResolver(qjs, code, this.opts);
			} catch (err: unknown) {
				// Keep the previous VM: its resolver is still cached
				qjs.dispose();
				throw err;
			}

			// Dispose the previous VM, now that it has a replacement
			if (this.qjs) {
				this.qjs.dispose();
			}
			this.qjs = qjs;

			// Cache the resolver
			this.resolver = resolver;

			// Store that sha1 hash for future comparison purposes
			this.resolverHash = hash;

			return this.resolver;
		} catch (err: unknown) {
			if (
				this.resolver &&
				(err as NodeJS.ErrnoException).code === 'ENOTMODIFIED'
			) {
				debug(
					'Got ENOTMODIFIED response, reusing previous proxy resolver'
				);
				return this.resolver;
			}
			throw toEvaluationError(err);
		}
	}

	/**
	 * Loads the contents of the PAC proxy file.
	 *
	 * @api private
	 */
	private async loadPacFile(): Promise<string> {
		debug('Loading PAC file: %o', this.uri);

		const { pacFetchOptions, ...fetchOptions } = this.opts;
		delete fetchOptions.proxyConnectOptions;
		const rs = await getUri(this.uri, {
			...fetchOptions,
			...pacFetchOptions,
			cache: this.cache,
		});
		debug('Got `Readable` instance for URI');
		this.cache = rs;

		const buf = await toBuffer(rs);
		debug('Read %o byte PAC file from URI', buf.length);

		return buf.toString('utf8');
	}

	/**
	 * Called when the node-core HTTP client library is creating a new HTTP request.
	 */
	async connect(
		req: http.ClientRequest,
		opts: AgentConnectOpts
	): Promise<http.Agent | net.Socket> {
		const { secureEndpoint } = opts;
		const isWebSocket = req.getHeader('upgrade') === 'websocket';

		// First, get a generated `FindProxyForURL()` function,
		// either cached or retrieved from the source
		const resolver = await this.getResolver();

		// Calculate the `url` parameter
		const protocol = secureEndpoint ? 'https:' : 'http:';
		const host =
			opts.host && net.isIPv6(opts.host) ? `[${opts.host}]` : opts.host;
		const defaultPort = secureEndpoint ? 443 : 80;
		// An origin-form path (starting with `/`) is appended to the origin
		// as-is, so that `//other.host/` is not treated as a different host.
		const { path } = req;
		const url = Object.assign(
			path.startsWith('/')
				? new URL(`${protocol}//${host}${path}`)
				: new URL(path, `${protocol}//${host}`),
			opts.port === defaultPort ? undefined : { port: String(opts.port) }
		);

		debug('url: %s', url);
		let result: string;
		try {
			result = await resolver(url);
		} catch (err: unknown) {
			throw toEvaluationError(err);
		}

		// Default to "DIRECT" if a falsey value was returned (or nothing)
		if (!result) {
			result = 'DIRECT';
		}

		const proxies = String(result)
			.trim()
			.split(/\s*;\s*/g)
			.filter(Boolean);

		if (this.opts.fallbackToDirect && !proxies.includes('DIRECT')) {
			proxies.push('DIRECT');
		}

		const { proxyConnectOptions, ...shared } = this.opts;
		delete shared.pacFetchOptions;
		delete shared.headers;
		if ('auth' in shared) delete shared.auth;
		const proxyOptions = { ...shared, ...proxyConnectOptions };

		for (const proxy of proxies) {
			let agent: Agent | null = null;
			let socket: net.Socket | null = null;
			const [type] = proxy.split(/\s+/, 1);
			const target = proxy.slice(type.length).trimStart();
			if (type !== 'DIRECT' && !isValidProxyTarget(target)) {
				req.emit('proxy', {
					proxy,
					error: new Error('Invalid PAC proxy target'),
				});
				continue;
			}
			debug(
				'Attempting to use proxy: %o',
				sanitizeProxyResultCredentials(proxy)
			);

			if (type === 'DIRECT') {
				// Direct connection to the destination endpoint
				if (secureEndpoint) {
					socket = tls.connect(setServernameFromNonIpHost(opts));
				} else {
					socket = net.connect(opts);
				}
			} else if (type === 'SOCKS' || type === 'SOCKS5') {
				// Use a SOCKSv5h proxy
				const { SocksProxyAgent } = await import('socks-proxy-agent');
				agent = new SocksProxyAgent(`socks://${target}`, proxyOptions);
			} else if (type === 'SOCKS4') {
				// Use a SOCKSv4a proxy
				const { SocksProxyAgent } = await import('socks-proxy-agent');
				agent = new SocksProxyAgent(
					`socks4a://${target}`,
					proxyOptions
				);
			} else if (
				type === 'PROXY' ||
				type === 'HTTP' ||
				type === 'HTTPS'
			) {
				// Use an HTTP or HTTPS proxy
				// http://dev.chromium.org/developers/design-documents/secure-web-proxy
				const proxyURL = `${
					type === 'HTTPS' ? 'https' : 'http'
				}://${target}`;
				if (secureEndpoint || isWebSocket) {
					const { HttpsProxyAgent } = await import(
						'https-proxy-agent'
					);
					agent = new HttpsProxyAgent(proxyURL, proxyOptions);
				} else {
					const { HttpProxyAgent } = await import('http-proxy-agent');
					agent = new HttpProxyAgent(proxyURL, proxyOptions);
				}
			}

			try {
				if (socket) {
					// "DIRECT" connection, wait for connection confirmation
					await once(socket, 'connect');
					req.emit('proxy', { proxy, socket });
					return socket;
				}
				if (agent) {
					const s = await agent.connect(req, opts);
					if (!(s instanceof net.Socket)) {
						throw new Error(
							'Expected a `net.Socket` to be returned from agent'
						);
					}
					req.emit('proxy', { proxy, socket: s });
					return s;
				}
				throw new Error(`Could not determine proxy type for: ${proxy}`);
			} catch (err) {
				debug(
					'Got error for proxy %o: %o',
					sanitizeProxyResultCredentials(proxy),
					err
				);
				req.emit('proxy', { proxy, error: err });
			}
		}

		throw new Error(
			`Failed to establish a socket connection to proxies: ${JSON.stringify(
				proxies.map(sanitizeProxyResultCredentials)
			)}`
		);
	}
}
