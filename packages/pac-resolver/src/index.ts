import { Context } from 'vm';
import { CompileOptions, compile } from 'degenerator';

/**
 * Built-in PAC functions.
 */
import dateRange from './dateRange.js';
import dnsDomainIs from './dnsDomainIs.js';
import dnsDomainLevels from './dnsDomainLevels.js';
import dnsResolve from './dnsResolve.js';
import isInNet from './isInNet.js';
import isPlainHostName from './isPlainHostName.js';
import isResolvable from './isResolvable.js';
import localHostOrDomainIs from './localHostOrDomainIs.js';
import myIpAddress from './myIpAddress.js';
import shExpMatch from './shExpMatch.js';
import timeRange from './timeRange.js';
import weekdayRange from './weekdayRange.js';
import type { QuickJS } from 'quickjs-wasi';

/**
 * Returns an asynchronous `FindProxyForURL()` function
 * from the given JS string (from a PAC file).
 */
export function createPacResolver(
	qjs: QuickJS,
	_str: string | Buffer,
	_opts: PacResolverOptions = {}
) {
	const str = Buffer.isBuffer(_str) ? _str.toString('utf8') : _str;

	// The sandbox to use for the `vm` context.
	const context: Context = {
		...sandbox,
		..._opts.sandbox,
	};

	// Construct the array of async function names to add `await` calls to.
	const names = Object.keys(context).filter((k) =>
		isAsyncFunction(context[k])
	);

	const opts: PacResolverOptions = {
		filename: 'proxy.pac',
		names,
		..._opts,
		sandbox: context,
	};

	// Compile the JS `FindProxyForURL()` function into an async function.
	const resolver = compile<string, [url: string, host: string]>(
		qjs,
		str,
		'FindProxyForURL',
		opts
	);

	function FindProxyForURL(
		url: string | URL,
		_host?: string
	): Promise<string> {
		const urlObj = typeof url === 'string' ? new URL(url) : url;
		// `URL#hostname` keeps the brackets around an IPv6 address, but PAC
		// files expect the bare address, which is what browsers pass as `host`
		const host = _host || urlObj.hostname.replace(/^\[|\]$/g, '');

		if (!host) {
			throw new TypeError('Could not determine `host`');
		}

		return resolver(urlObj.href, host);
	}

	Object.defineProperty(FindProxyForURL, 'toString', {
		value: () => resolver.toString(),
		enumerable: false,
	});

	return FindProxyForURL;
}

export type GMT = 'GMT';
export type Hour =
	| 0
	| 1
	| 2
	| 3
	| 4
	| 5
	| 6
	| 7
	| 8
	| 9
	| 10
	| 11
	| 12
	| 13
	| 14
	| 15
	| 16
	| 17
	| 18
	| 19
	| 20
	| 21
	| 22
	| 23;
export type Day =
	| 1
	| 2
	| 3
	| 4
	| 5
	| 6
	| 7
	| 8
	| 9
	| 10
	| 11
	| 12
	| 13
	| 14
	| 15
	| 16
	| 17
	| 18
	| 19
	| 20
	| 21
	| 22
	| 23
	| 24
	| 25
	| 26
	| 27
	| 28
	| 29
	| 30
	| 31;
export type Weekday = 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';
export type Month =
	| 'JAN'
	| 'FEB'
	| 'MAR'
	| 'APR'
	| 'MAY'
	| 'JUN'
	| 'JUL'
	| 'AUG'
	| 'SEP'
	| 'OCT'
	| 'NOV'
	| 'DEC';
export type PacResolverOptions = CompileOptions;
export interface FindProxyForURLCallback {
	(err?: Error | null, result?: string): void;
}
export type FindProxyForURL = ReturnType<typeof createPacResolver>;

export const sandbox = Object.freeze({
	alert: (message = '') => console.log('%s', message),
	dateRange,
	dnsDomainIs,
	dnsDomainLevels,
	dnsResolve,
	isInNet,
	isPlainHostName,
	isResolvable,
	localHostOrDomainIs,
	myIpAddress,
	shExpMatch,
	timeRange,
	weekdayRange,
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isAsyncFunction(v: any): boolean {
	if (typeof v !== 'function') return false;
	// Native `AsyncFunction`
	if (v.constructor.name === 'AsyncFunction') return true;
	// TypeScript compiled
	if (String(v).indexOf('__awaiter(') !== -1) return true;
	// Legacy behavior - set `async` property on the function
	return Boolean(v.async);
}
