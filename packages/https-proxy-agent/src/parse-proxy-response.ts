import createDebug from 'debug';
import { IncomingHttpHeaders, maxHeaderSize } from 'http';
import { Readable } from 'stream';

const debug = createDebug('https-proxy-agent:parse-proxy-response');

export interface ConnectResponse {
	statusCode: number;
	statusText: string;
	headers: IncomingHttpHeaders;
}

export function parseProxyResponse(
	socket: Readable
): Promise<{ connect: ConnectResponse; buffered: Buffer }> {
	return new Promise((resolve, reject) => {
		// we need to buffer any HTTP traffic that happens with the proxy before we get
		// the CONNECT response, so that if the response is anything other than an "200"
		// response code, then we can re-play the "data" events on the socket once the
		// HTTP parser is hooked up...
		let buffersLength = 0;
		const buffers: Buffer[] = [];
		let connect: ConnectResponse | undefined;
		let bodyStart = 0;
		// The last few bytes received, so that a "\r\n\r\n" split across
		// chunks is still found without searching everything again.
		let tail = Buffer.alloc(0);

		function read() {
			const b = socket.read();
			if (b) ondata(b);
			else socket.once('readable', read);
		}

		function cleanup() {
			socket.removeListener('end', onend);
			socket.removeListener('close', onclose);
			socket.removeListener('error', onerror);
			socket.removeListener('readable', read);
		}

		function onend() {
			debug('onend');
			socket.destroy();
		}

		// A TLS socket that ends during the handshake emits "error" after
		// "end". Reject on "close", so that the error is reported first.
		function onclose() {
			cleanup();
			debug('onclose');
			if (connect) {
				// The proxy closed the connection before sending the whole
				// body. Replay whatever was received.
				resolve({
					connect,
					buffered: Buffer.concat(buffers, buffersLength),
				});
				return;
			}
			reject(
				new Error(
					'Proxy connection ended before receiving CONNECT response'
				)
			);
		}

		function onerror(err: Error) {
			cleanup();
			debug('onerror %o', err);
			if (connect) {
				// The headers already arrived, so replay what was received.
				resolve({
					connect,
					buffered: Buffer.concat(buffers, buffersLength),
				});
				return;
			}
			reject(err);
		}

		function ondata(b: Buffer) {
			const previousLength = buffersLength;
			buffers.push(b);
			buffersLength += b.length;

			if (connect) {
				onbody(connect);
				return;
			}

			// Only search the new data, plus the end of the previous data in
			// case the "\r\n\r\n" is split across chunks.
			const searched = Buffer.concat([tail, b]);
			const index = searched.indexOf('\r\n\r\n');
			const endOfHeaders =
				index === -1 ? -1 : previousLength - tail.length + index;
			const maxHeadersLength = getMaxHeadersLength();

			if (
				endOfHeaders === -1
					? buffersLength >= maxHeadersLength
					: endOfHeaders + 4 > maxHeadersLength
			) {
				socket.destroy();
				return reject(
					new Error('Proxy CONNECT response headers too large')
				);
			}

			if (endOfHeaders === -1) {
				// keep buffering
				debug('have not received end of HTTP headers yet...');
				tail = searched.subarray(-3);
				read();
				return;
			}

			const buffered = Buffer.concat(buffers, buffersLength);

			const headerParts = buffered
				.slice(0, endOfHeaders)
				.toString('ascii')
				.split('\r\n');
			const firstLine = headerParts.shift();
			if (!firstLine) {
				socket.destroy();
				return reject(
					new Error('No header received from proxy CONNECT response')
				);
			}
			const firstLineParts = firstLine.split(' ');
			const statusCode = +firstLineParts[1];
			const statusText = firstLineParts.slice(2).join(' ');
			const headers: IncomingHttpHeaders = {};
			for (const header of headerParts) {
				if (!header) continue;
				const firstColon = header.indexOf(':');
				if (firstColon === -1) {
					socket.destroy();
					return reject(
						new Error(
							`Invalid header from proxy CONNECT response: "${header}"`
						)
					);
				}
				const key = header.slice(0, firstColon).toLowerCase();
				const value = header.slice(firstColon + 1).trimStart();
				const current = headers[key];
				if (typeof current === 'string') {
					headers[key] = [current, value];
				} else if (Array.isArray(current)) {
					current.push(value);
				} else {
					headers[key] = value;
				}
			}
			debug('got proxy server response: %o %o', firstLine, headers);
			connect = {
				statusCode,
				statusText,
				headers,
			};
			bodyStart = endOfHeaders + 4;
			onbody(connect);
		}

		function onbody(response: ConnectResponse) {
			// A non-200 response is replayed to the HTTP client after the
			// proxy socket is closed, so wait for its whole body first, or
			// the client sees the response end early. A 200 response has no
			// body: the bytes after its headers belong to the tunnel.
			const bodyLength = getExpectedBodyLength(response);
			if (
				response.statusCode !== 200 &&
				buffersLength - bodyStart < bodyLength
			) {
				debug('have not received the whole proxy response body yet...');
				read();
				return;
			}
			cleanup();
			resolve({
				connect: response,
				buffered: Buffer.concat(buffers, buffersLength),
			});
		}

		socket.on('error', onerror);
		socket.on('end', onend);
		socket.on('close', onclose);

		read();
	});
}

// Largest CONNECT response headers to buffer before giving up, so that a
// proxy can't make the agent buffer data forever. 64 KiB is four times
// Node.js' default `maxHeaderSize` of 16 KiB, so no response that Node.js
// itself would accept is rejected, and a larger `--max-http-header-size`
// raises the limit too.
function getMaxHeadersLength(): number {
	return Math.max(maxHeaderSize, 64 * 1024);
}

// Largest response body to wait for before replaying what was received.
const MAX_BODY_LENGTH = 64 * 1024;

function getExpectedBodyLength({ headers }: ConnectResponse): number {
	const contentLength = Number(headers['content-length']);
	if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
		return 0;
	}
	return Math.min(contentLength, MAX_BODY_LENGTH);
}
