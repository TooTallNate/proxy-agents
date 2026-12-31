import * as net from 'net';
import * as http from 'http';
import * as os from 'os';
import pkg from './pkg.js';

import createDebug from 'debug';

// log levels
const debug = {
	request: createDebug('proxy ← ← ←'),
	response: createDebug('proxy → → →'),
	proxyRequest: createDebug('proxy ↑ ↑ ↑'),
	proxyResponse: createDebug('proxy ↓ ↓ ↓'),
};

// hostname
const hostname = os.hostname();

export interface ProxyServer extends http.Server {
	/**
	 * Function that decides whether a request is authorized, usually by
	 * checking its `Proxy-Authorization` header. When it returns `false`, the
	 * client gets a "407 Proxy Authentication Required" response with the
	 * `proxyAuthenticate` challenge.
	 *
	 * @deprecated The `'negotiate'` value can't verify a Negotiate token, so it
	 * now rejects every request. Set `proxyAuthenticate` to `'Negotiate'` and
	 * verify the token in an `authenticate()` function instead.
	 */
	authenticate?:
		| ((req: http.IncomingMessage) => boolean | Promise<boolean>)
		| 'negotiate';
	/**
	 * The `Proxy-Authenticate` header value sent with a 407 response, for
	 * example `'Negotiate'`. Defaults to `'Basic realm="proxy"'`.
	 */
	proxyAuthenticate?: string;
	localAddress?: string;
}

let warnedNegotiate = false;

/**
 * Sets up an `http.Server` or `https.Server` instance with the necessary
 * "request" and "connect" event listeners in order to make the server act
 * as an HTTP proxy.
 */
export function createProxy(server?: http.Server): ProxyServer {
	if (!server) server = http.createServer();
	server.on('request', onrequestListener);
	server.on('connect', function (this: ProxyServer, req, socket, head) {
		onconnect.call(this, req, socket as net.Socket, head).catch((err) => {
			debug.request('CONNECT %s failed:\n%s', req.url, err.stack || err);
			socket.destroy();
		});
	});
	return server;
}

/**
 * 13.5.1 End-to-end and Hop-by-hop Headers
 *
 * Hop-by-hop headers must be removed by the proxy before passing it on to the
 * next endpoint. Per-request basis hop-by-hop headers MUST be listed in a
 * Connection header, (section 14.10) to be introduced into HTTP/1.1 (or later).
 */
const hopByHopHeaders = [
	'Connection',
	'Keep-Alive',
	'Proxy-Authenticate',
	'Proxy-Authorization',
	'TE',
	'Trailer',
	'Trailers',
	'Transfer-Encoding',
	'Upgrade',
];

// create a case-insensitive RegExp to match "hop by hop" headers
const isHopByHop = new RegExp('^(' + hopByHopHeaders.join('|') + ')$', 'i');

/**
 * Iterator function for the request/response's "headers".
 */
function* eachHeader(obj: http.IncomingMessage) {
	// every even entry is a "key", every odd entry is a "value"
	let key: string | null = null;
	for (const v of obj.rawHeaders) {
		if (key === null) {
			key = v;
		} else {
			yield [key, v];
			key = null;
		}
	}
}

/**
 * The "request" event listener. `onrequest()` is async, and an error thrown in
 * it would otherwise be an unhandled rejection, which ends the process.
 */
function onrequestListener(
	this: ProxyServer,
	req: http.IncomingMessage,
	res: http.ServerResponse
) {
	onrequest.call(this, req, res).catch((err: unknown) => {
		debug.request(
			'%s %s failed:\n%s',
			req.method,
			req.url,
			(err as Error)?.stack || err
		);
		if (res.headersSent) {
			req.socket.destroy();
		} else {
			res.writeHead(500);
			res.end();
		}
	});
}

/**
 * HTTP GET/POST/DELETE/PUT, etc. proxy requests.
 */
async function onrequest(
	this: ProxyServer,
	req: http.IncomingMessage,
	res: http.ServerResponse
) {
	debug.request('%s %s HTTP/%s ', req.method, req.url, req.httpVersion);
	const socket = req.socket;

	// pause the socket during authentication so no data is lost
	socket.pause();

	try {
		const success = await authenticate(this, req);
		if (!success) return requestAuthorization(req, res, this);
	} catch (_err: unknown) {
		const err = _err as Error;
		// an error occurred during login!
		res.writeHead(500);
		res.end((err.stack || err.message || err) + '\n');
		return;
	}

	socket.resume();

	// Reject excessively long URLs to prevent potential DoS
	if (req.url && req.url.length > 4096) {
		res.writeHead(414);
		res.end();
		return;
	}

	let parsed: URL;
	try {
		parsed = new URL(req.url || '/', 'http://localhost');
	} catch (_err: unknown) {
		// e.g. "http://[" or a port above 65535
		debug.response('HTTP/1.1 400 Bad Request (invalid URL)');
		res.writeHead(400);
		res.end('Invalid request URL\n');
		return;
	}

	// `http.request()` throws for more than one "Host" header
	let hostHeaders = 0;
	for (const [key] of eachHeader(req)) {
		if (key.toLowerCase() === 'host') hostHeaders++;
	}
	if (hostHeaders > 1) {
		debug.response('HTTP/1.1 400 Bad Request (multiple Host headers)');
		res.writeHead(400);
		res.end('Multiple "Host" headers\n');
		return;
	}

	// setup outbound proxy request HTTP headers
	const headers: http.OutgoingHttpHeaders = {};
	let hasXForwardedFor = false;
	let hasVia = false;
	const via = '1.1 ' + hostname + ' (proxy/' + pkg.version + ')';

	for (const header of eachHeader(req)) {
		debug.request('Request Header: %o', header);
		const key = header[0];
		let value = header[1];
		const keyLower = key.toLowerCase();

		if (!hasXForwardedFor && 'x-forwarded-for' === keyLower) {
			// append to existing "X-Forwarded-For" header
			// http://en.wikipedia.org/wiki/X-Forwarded-For
			hasXForwardedFor = true;
			if (typeof socket.remoteAddress === 'string') {
				value += ', ' + socket.remoteAddress;
				debug.proxyRequest(
					'appending to existing "%s" header: "%s"',
					key,
					value
				);
			}
		}

		if (!hasVia && 'via' === keyLower) {
			// append to existing "Via" header
			hasVia = true;
			value += ', ' + via;
			debug.proxyRequest(
				'appending to existing "%s" header: "%s"',
				key,
				value
			);
		}

		if (isHopByHop.test(key)) {
			debug.proxyRequest('ignoring hop-by-hop header "%s"', key);
		} else {
			const v = headers[key] as string;
			if (Array.isArray(v)) {
				v.push(value);
			} else if (null != v) {
				headers[key] = [v, value];
			} else {
				headers[key] = value;
			}
		}
	}

	// The request body is read without the client's chunked framing, and
	// `Transfer-Encoding` was dropped above as a hop-by-hop header. Forward it
	// so that the body is chunked again: Node.js only frames a body by itself
	// for some methods (not GET, HEAD, DELETE, OPTIONS or TRACE). Unframed, the
	// body would be read as the next request on the upstream connection, which
	// the proxy reuses for other clients.
	const transferEncoding = req.headers['transfer-encoding'];
	if (transferEncoding !== undefined) {
		// Node.js only accepts this without `insecureHTTPParser`
		if (!/(?:^|,)[ \t]*chunked[ \t]*$/i.test(transferEncoding)) {
			debug.response('HTTP/1.1 400 Bad Request (unframed request body)');
			res.writeHead(400);
			res.end('"Transfer-Encoding" must end with "chunked"\n');
			return;
		}
		// e.g. "gzip, chunked", where Node.js only removed the chunking
		headers['Transfer-Encoding'] = transferEncoding;
		// `Transfer-Encoding` overrides `Content-Length` (RFC 9112, 6.3)
		for (const key of Object.keys(headers)) {
			if (key.toLowerCase() === 'content-length') delete headers[key];
		}
	}

	// add "X-Forwarded-For" header if it's still not here by now
	// http://en.wikipedia.org/wiki/X-Forwarded-For
	if (!hasXForwardedFor && typeof socket.remoteAddress === 'string') {
		headers['X-Forwarded-For'] = socket.remoteAddress;
		debug.proxyRequest(
			'adding new "X-Forwarded-For" header: "%s"',
			headers['X-Forwarded-For']
		);
	}

	// add "Via" header if still not set by now
	if (!hasVia) {
		headers.Via = via;
		debug.proxyRequest('adding new "Via" header: "%s"', headers.Via);
	}

	// custom `http.Agent` support, set `server.agent`
	//let agent = server.agent;
	//if (null != agent) {
	//	debug.proxyRequest(
	//		'setting custom `http.Agent` option for proxy request: %s',
	//		agent
	//	);
	//	parsed.agent = agent;
	//	agent = null;
	//}

	//if (!parsed.port) {
	//	// default the port number if not specified, for >= node v0.11.6...
	//	// https://github.com/joyent/node/issues/6199
	//	parsed.port = 80;
	//}

	if (parsed.protocol !== 'http:') {
		// only "http://" is supported, "https://" should use CONNECT method
		res.writeHead(400);
		res.end(
			`Only "http:" protocol prefix is supported (got: "${parsed.protocol}")\n`
		);
		return;
	}

	let gotResponse = false;
	const proxyReq = http.request({
		protocol: parsed.protocol,
		hostname: parsed.hostname.replace(/^\[|]$/g, ''),
		port: parsed.port,
		path: parsed.pathname + parsed.search,
		method: req.method,
		headers,
		localAddress: this.localAddress,
	});
	debug.proxyRequest('%s %s HTTP/1.1 ', proxyReq.method, proxyReq.path);

	proxyReq.on('response', function (proxyRes) {
		debug.proxyResponse('HTTP/1.1 %s', proxyRes.statusCode);
		gotResponse = true;

		const headers: http.OutgoingHttpHeaders = {};
		for (const [key, value] of eachHeader(proxyRes)) {
			debug.proxyResponse('Proxy Response Header: "%s: %s"', key, value);
			if (isHopByHop.test(key)) {
				debug.response('ignoring hop-by-hop header "%s"', key);
			} else {
				const v = headers[key] as string;
				if (Array.isArray(v)) {
					v.push(value);
				} else if (null != v) {
					headers[key] = [v, value];
				} else {
					headers[key] = value;
				}
			}
		}

		debug.response('HTTP/1.1 %s', proxyRes.statusCode);
		res.on('finish', onfinish);
		try {
			res.writeHead(proxyRes.statusCode || 200, headers);
		} catch (err: unknown) {
			// Node.js refuses to send this response on, for example a status
			// below 100. This runs in an event listener, so a throw here would
			// end the process.
			debug.response(
				'invalid upstream response, sending 502 instead: %s',
				(err as Error)?.message || err
			);
			proxyRes.resume();
			res.writeHead(502);
			res.end();
			return;
		}
		proxyRes.pipe(res);
	});

	proxyReq.on('error', function (err: NodeJS.ErrnoException) {
		debug.proxyResponse(
			'proxy HTTP request "error" event\n%s',
			err.stack || err
		);
		cleanup();
		if (gotResponse) {
			debug.response(
				'already sent a response, just destroying the socket...'
			);
			socket.destroy();
		} else if ('ENOTFOUND' == err.code) {
			debug.response('HTTP/1.1 404 Not Found');
			res.writeHead(404);
			res.end();
		} else {
			debug.response('HTTP/1.1 500 Internal Server Error');
			res.writeHead(500);
			res.end();
		}
	});

	// if the client closes the connection prematurely,
	// then close the upstream socket
	function onclose() {
		debug.request(
			'client socket "close" event, aborting HTTP request to "%s"',
			req.url
		);
		proxyReq.abort();
		cleanup();
	}
	socket.on('close', onclose);

	function onfinish() {
		debug.response('"finish" event');
		cleanup();
	}

	function cleanup() {
		debug.response('cleanup');
		socket.removeListener('close', onclose);
		res.removeListener('finish', onfinish);
	}

	req.pipe(proxyReq);
}

/**
 * HTTP CONNECT proxy requests.
 */
async function onconnect(
	this: ProxyServer,
	req: http.IncomingMessage,
	socket: net.Socket,
	head: Buffer
) {
	debug.request('%s %s HTTP/%s ', req.method, req.url, req.httpVersion);

	let res: http.ServerResponse | null;
	let gotResponse = false;

	// define request socket event listeners
	socket.on('close', function onclientclose() {
		debug.request('HTTP request %s socket "close" event', req.url);
	});

	socket.on('end', function onclientend() {
		debug.request('HTTP request %s socket "end" event', req.url);
	});

	socket.on('error', function onclienterror(err) {
		debug.request(
			'HTTP request %s socket "error" event:\n%s',
			req.url,
			err.stack || err
		);
	});

	// define target socket event listeners
	function ontargetclose() {
		debug.proxyResponse('proxy target %s "close" event', req.url);
		socket.destroy();
	}

	function ontargetend() {
		debug.proxyResponse('proxy target %s "end" event', req.url);
	}

	function ontargeterror(err: NodeJS.ErrnoException) {
		debug.proxyResponse(
			'proxy target %s "error" event:\n%s',
			req.url,
			err.stack || err
		);
		if (gotResponse) {
			debug.response(
				'already sent a response, just destroying the socket...'
			);
			socket.destroy();
		} else if (err.code === 'ENOTFOUND') {
			debug.response('HTTP/1.1 404 Not Found');
			if (res) {
				res.writeHead(404);
				res.end();
			}
		} else {
			debug.response('HTTP/1.1 500 Internal Server Error');
			if (res) {
				res.writeHead(500);
				res.end();
			}
		}
	}

	function ontargetconnect() {
		debug.proxyResponse('proxy target %s "connect" event', req.url);
		debug.response('HTTP/1.1 200 Connection established');
		gotResponse = true;

		if (res) {
			res.removeListener('finish', onfinish);

			res.writeHead(200, 'Connection established');
			res.flushHeaders();

			// relinquish control of the `socket` from the ServerResponse instance
			res.detachSocket(socket);

			// nullify the ServerResponse object, so that it can be cleaned
			// up before this socket proxying is completed
			res = null;
		}

		// forward any data that the client sent along with the CONNECT request
		if (head.length) target.write(head);

		socket.pipe(target);
		target.pipe(socket);
	}

	// create the `res` instance for this request since Node.js
	// doesn't provide us with one :(
	res = new http.ServerResponse(req);
	res.shouldKeepAlive = false;
	res.chunkedEncoding = false;
	res.useChunkedEncodingByDefault = false;
	res.assignSocket(socket);

	// called for the ServerResponse's "finish" event
	// XXX: normally, node's "http" module has a "finish" event listener that would
	// take care of closing the socket once the HTTP response has completed, but
	// since we're making this ServerResponse instance manually, that event handler
	// never gets hooked up, so we must manually close the socket...
	function onfinish() {
		debug.response('response "finish" event');
		if (res) {
			res.detachSocket(socket);
		}
		socket.end();
		// discard any unread data, so that the client's "end" is seen
		socket.resume();
	}
	res.once('finish', onfinish);

	// pause the socket during authentication so no data is lost
	socket.pause();

	try {
		const success = await authenticate(this, req);
		if (!success) return requestAuthorization(req, res, this);
	} catch (_err) {
		const err = _err as Error;
		// an error occurred during login!
		res.writeHead(500);
		res.end((err.stack || err.message || err) + '\n');
		return;
	}

	// the socket stays paused until it is piped to the target, so that
	// data sent while connecting is not lost

	if (!req.url) {
		throw new TypeError('No "url" provided');
	}

	// Reject excessively long URLs to prevent potential DoS
	if (req.url.length > 4096) {
		debug.response('HTTP/1.1 414 URI Too Long');
		if (res) {
			res.writeHead(414);
			res.end();
		}
		return;
	}

	// `req.url` should look like "example.com:443"
	const lastColon = req.url.lastIndexOf(':');
	const host = req.url.substring(0, lastColon);
	const port = parseInt(req.url.substring(lastColon + 1), 10);
	const localAddress = this.localAddress;
	const opts = { host: host.replace(/^\[|\]$/g, ''), port, localAddress };

	debug.proxyRequest('connecting to proxy target %o', opts);
	const target = net.connect(opts);
	target.on('connect', ontargetconnect);
	target.on('close', ontargetclose);
	target.on('error', ontargeterror);
	target.on('end', ontargetend);
}

/**
 * Checks `Proxy-Authorization` request headers. Same logic applied to CONNECT
 * requests as well as regular HTTP requests.
 */
async function authenticate(server: ProxyServer, req: http.IncomingMessage) {
	if (server.authenticate === 'negotiate') {
		// This used to accept any "Negotiate" header without verifying the
		// token, which let anyone use the proxy. There's nothing here that can
		// verify a token, so reject the request.
		debug.request(
			'rejecting request (negotiate) "%s %s"',
			req.method,
			req.url
		);
		if (!warnedNegotiate) {
			warnedNegotiate = true;
			process.emitWarning(
				'`server.authenticate = "negotiate"` can\'t verify Negotiate tokens, so every request is rejected. ' +
					'Set `server.proxyAuthenticate = "Negotiate"` and verify the token in a `server.authenticate()` function instead.',
				{ type: 'DeprecationWarning', code: 'PROXY_NEGOTIATE' }
			);
		}
		return false;
	}
	if (typeof server.authenticate === 'function') {
		debug.request('authenticating request "%s %s"', req.method, req.url);
		return server.authenticate(req);
	}
	// no `server.authenticate()` function, so just allow the request
	return true;
}

/**
 * Sends a "407 Proxy Authentication Required" HTTP response to the `socket`.
 */
function requestAuthorization(
	req: http.IncomingMessage,
	res: http.ServerResponse,
	server?: ProxyServer
) {
	debug.response(
		'requesting proxy authorization for "%s %s"',
		req.method,
		req.url
	);

	let challenge = server?.proxyAuthenticate;
	if (!challenge) {
		challenge =
			server?.authenticate === 'negotiate'
				? 'Negotiate'
				: 'Basic realm="proxy"';
	}

	res.writeHead(407, { 'Proxy-Authenticate': challenge });
	res.end('Proxy authorization required');
}
