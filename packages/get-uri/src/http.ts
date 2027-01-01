import http_ from 'http';
import https from 'https';
import { once } from 'events';
import { Readable } from 'stream';
import createDebug from 'debug';
import { GetUriProtocol } from './index.js';
import HTTPError from './http-error.js';
import NotFoundError from './notfound.js';
import NotModifiedError from './notmodified.js';

const debug = createDebug('get-uri:http');

type HttpOrHttpsModule = typeof http_ | typeof https;

export interface HttpReadableProps {
	date?: number;
	parsed?: URL;
	redirects?: HttpReadable[];
}

export interface HttpReadable extends Readable, HttpReadableProps {}

export interface HttpIncomingMessage
	extends http_.IncomingMessage,
		HttpReadableProps {}

export interface HttpOptions extends https.RequestOptions {
	cache?: HttpReadable;
	http?: HttpOrHttpsModule;
	redirects?: HttpReadable[];
	maxRedirects?: number;
}

/**
 * Returns a Readable stream from an "http:" URI.
 */
export const http: GetUriProtocol<HttpOptions> = async (url, opts = {}) => {
	debug('GET %o', url.href);

	// a cached redirect says nothing about its destination, so it's requested
	// again, without validators. Each hop is checked against its own entry
	const cached = getCache(url, opts.cache);
	const isRedirect = Math.floor((cached?.statusCode ?? 0) / 100) === 3;
	const cache = isRedirect ? null : cached;

	// first check the previous Expires and/or Cache-Control headers
	// of a previous response if a `cache` was provided
	if (cache && isFresh(cache) && typeof cache.statusCode === 'number') {
		throw new NotModifiedError();
	}

	// 5 redirects allowed by default
	const maxRedirects =
		typeof opts.maxRedirects === 'number' ? opts.maxRedirects : 5;
	debug('allowing %o max redirects', maxRedirects);

	let mod;
	if (opts.http) {
		// the `https` module passed in from the "http.js" file
		mod = opts.http;
		debug('using secure `https` core module');
	} else {
		mod = http_;
		debug('using `http` core module');
	}

	const options = { ...opts };

	// add "cache validation" headers if a `cache` was provided
	if (cache) {
		const prevHeaders = options.headers;
		const headers: http_.OutgoingHttpHeaders = {};
		if (prevHeaders && !Array.isArray(prevHeaders)) {
			Object.assign(headers, prevHeaders);
		}
		options.headers = headers;

		const lastModified = cache.headers['last-modified'];
		if (lastModified) {
			headers['If-Modified-Since'] = lastModified;
			debug('added "If-Modified-Since" request header: %o', lastModified);
		}

		const etag = cache.headers.etag;
		if (etag) {
			headers['If-None-Match'] = etag;
			debug('added "If-None-Match" request header: %o', etag);
		}
	}

	const req = mod.get(url, options);
	const [res]: HttpIncomingMessage[] = await once(req, 'response');
	const code = res.statusCode || 0;

	// assign a Date to this response for the "Cache-Control" delta calculation
	res.date = Date.now();
	res.parsed = url;

	debug('got %o response status code', code);

	// any 2xx response is a "success" code
	const type = (code / 100) | 0;

	// check for a 3xx "redirect" status code
	const location = res.headers.location;
	if (type === 3 && location) {
		const redirects = opts.redirects ?? [];

		if (redirects.length < maxRedirects) {
			debug('got a "redirect" status code with Location: %o', location);

			// flush this response - we're not going to use it
			res.resume();

			// hang on to this Response object for the "redirects" Array
			redirects.push(res);

			const newUri = new URL(location, url.href);
			debug('resolved redirect URL: %o', newUri.href);

			const left = maxRedirects - redirects.length;
			debug('%o more redirects allowed after this one', left);

			// copy, so that the caller's `opts` object can be used again
			const nextOpts: HttpOptions = { ...opts, redirects };

			// check if redirecting to a different protocol
			if (newUri.protocol !== url.protocol) {
				nextOpts.http =
					newUri.protocol === 'https:' ? https : undefined;
			}

			// don't send credentials to a different origin
			return http(
				newUri,
				newUri.origin === url.origin
					? nextOpts
					: stripCredentials(nextOpts, newUri)
			);
		}
	}

	// if we didn't get a 2xx "success" status code, then create an Error object
	if (type !== 2) {
		res.resume();
		if (code === 304) {
			throw new NotModifiedError();
		} else if (code === 404) {
			throw new NotFoundError();
		}
		// other HTTP-level error
		throw new HTTPError(code);
	}

	if (opts.redirects) {
		// store a reference to the "redirects" Array on the Response object so that
		// they can be inspected during a subsequent call to GET the same URI
		res.redirects = opts.redirects;
	}

	return res;
};

const CREDENTIAL_HEADERS = new Set([
	'authorization',
	'cookie',
	'proxy-authorization',
]);

/**
 * Returns a copy of `opts` without the `auth` option and the credential
 * headers, for following a redirect to a different origin. The `Host`
 * header is dropped too, since it belongs to the previous origin.
 *
 * @api private
 */

function stripCredentials(opts: HttpOptions, newUri: URL): HttpOptions {
	const stripped = { ...opts };
	delete stripped.auth;
	const { headers } = opts;
	if (isHeadersArray(headers)) {
		// Node.js doesn't add a `Host` header for the flat array form,
		// so point the given one at the new origin instead of dropping it
		const newHeaders: string[] = [];
		for (let i = 0; i < headers.length; i += 2) {
			const name = String(headers[i]).toLowerCase();
			if (CREDENTIAL_HEADERS.has(name)) continue;
			newHeaders.push(
				headers[i],
				name === 'host' ? newUri.host : headers[i + 1]
			);
		}
		stripped.headers = newHeaders;
	} else if (headers) {
		const newHeaders: http_.OutgoingHttpHeaders = {};
		for (const name of Object.keys(headers)) {
			const lower = name.toLowerCase();
			if (CREDENTIAL_HEADERS.has(lower) || lower === 'host') continue;
			newHeaders[name] = headers[name];
		}
		stripped.headers = newHeaders;
	}
	return stripped;
}

function isHeadersArray(
	headers: HttpOptions['headers']
): headers is readonly string[] {
	return Array.isArray(headers);
}

/**
 * Returns `true` if the provided cache's "freshness" is valid. That is, either
 * the Cache-Control header or Expires header values are still within the allowed
 * time period.
 *
 * @return {Boolean}
 * @api private
 */

function isFresh(cache: HttpIncomingMessage): boolean {
	let fresh = false;
	let expires = parseInt(cache.headers.expires || '', 10);
	const cacheControl = cache.headers['cache-control'];

	if (cacheControl) {
		// for Cache-Control rules, see: http://www.mnot.net/cache_docs/#CACHE-CONTROL
		debug('Cache-Control: %o', cacheControl);

		let maxAge: string | undefined;
		const parts = cacheControl.split(/,\s*?\b/);
		for (let i = 0; i < parts.length; i++) {
			const part = parts[i];
			const subparts = part.split('=');
			const name = subparts[0];
			switch (name) {
				case 'max-age':
					if (maxAge !== undefined) break;
					maxAge = part;
					expires =
						(cache.date || 0) + parseInt(subparts[1], 10) * 1000;
					fresh = Date.now() < expires;
					break;
				case 'must-revalidate':
					// XXX: what we supposed to do here?
					break;
				case 'no-cache':
				case 'no-store':
					debug(
						'cache is "stale" due to explicit %o Cache-Control param',
						name
					);
					return false;
				default:
					// ignore unknown cache value
					break;
			}
		}
		if (maxAge !== undefined) {
			if (fresh) {
				debug(
					'cache is "fresh" due to previous %o Cache-Control param',
					maxAge
				);
			}
			return fresh;
		}
	} else if (expires) {
		// for Expires rules, see: http://www.mnot.net/cache_docs/#EXPIRES
		debug('Expires: %o', expires);
		fresh = Date.now() < expires;
		if (fresh) {
			debug('cache is "fresh" due to previous Expires response header');
		}
		return fresh;
	}

	return false;
}

/**
 * Attempts to return a previous Response object from a previous GET call to the
 * same URI.
 *
 * @api private
 */

function getCache(url: URL, cache?: HttpReadable): HttpIncomingMessage | null {
	if (cache) {
		if (cache.parsed && cache.parsed.href === url.href) {
			return cache as HttpIncomingMessage;
		}
		if (cache.redirects) {
			for (let i = 0; i < cache.redirects.length; i++) {
				const c = getCache(url, cache.redirects[i]);
				if (c) {
					return c as HttpIncomingMessage;
				}
			}
		}
	}
	return null;
}
