# https-proxy-agent

## 9.1.2

### Patch Changes

- 6cf1dc8: Emit an `error` on the request when the proxy answers the CONNECT request for an `https:` target with a status that is neither 200 nor an error. Before, such a response, like a redirect, a 201, or a 1xx followed by a second response, was handed to the HTTP client as if it came from the target server, even though no TLS connection to the server was made. Error responses such as 407 or 502 are still passed on to the HTTP client as before.

## 9.1.1

### Patch Changes

- 71f8d87: Fix an unhandled "error" event that crashed the process when an HTTPS proxy closed the connection during the TLS handshake.
- bd655c6: Keep data from the target server that arrives in the same packet as the proxy's `200` response to `CONNECT`. Before, any bytes after the end of the response headers were thrown away, so the start of the target's response (for example a server that speaks first, or a TLS handshake message) was lost and the request could hang. They're now put back on the socket, the same way Node.js passes them as `head` to the `'connect'` event.
- 35239c5: Stop the proxy's response to `CONNECT` from costing quadratic time and unbounded memory. Before, every chunk received made all the data so far get copied and searched again for the end of the headers, so a proxy sending its response a few bytes at a time could block the event loop for seconds, and headers that never ended were buffered forever. Now only the new data is searched and the response is copied once, and the request emits an "error" and the connection to the proxy is closed when the response headers are larger than 64 KiB (or Node.js' `--max-http-header-size`, if that is larger).
- e84aed7: Honor the `timeout` option. Before, it was only passed to the socket connecting to the proxy, where nothing listened for its "timeout" event, so a proxy that never answered the CONNECT request left the request hanging, and the timeout was also lost once the tunnel was up. Now the socket is destroyed and the request emits an "error" when the proxy doesn't answer in time, and after the tunnel is established the request emits "timeout" when the socket is idle, like with a regular `http.Agent`.
- 532b8ea: Check an HTTPS server's certificate against the right host when the request URL uses an IP address, like `https://127.0.0.1/`. The `host` option was dropped before the TLS upgrade, and since no `servername` is set for IP addresses, Node.js checked the certificate against `localhost` instead, failing with `ERR_TLS_CERT_ALTNAME_INVALID` for a certificate issued to the IP. The host is now passed through, the same way Node.js's own `https.Agent` does it.
- 608198f: Wait for the whole body of a non-200 CONNECT response (up to its `Content-Length`, capped at 64 KiB) before replaying it to the HTTP client. Previously only the bytes that arrived with the headers were replayed, so a body sent in a later TCP segment was cut off and the client saw the response abort instead of a complete error response.
- Updated dependencies [c788d8b]
- Updated dependencies [f99ced4]
- Updated dependencies [1428e29]
  - agent-base@9.0.1
  - proxy-agent-negotiate@1.1.1

## 9.1.0

### Minor Changes

- 84e85ed: Add `onProxyAuth` callback and `negotiate` option for Kerberos/SPNEGO proxy authentication

  - Extract shared Negotiate/SPNEGO auth logic into new `proxy-agent-negotiate` package
  - Added optional `onProxyAuth` async callback to `HttpsProxyAgent` and `HttpProxyAgent` options
  - When the proxy responds with 407 Proxy-Authentication Required, the callback is invoked with the response and auth scheme
  - The callback returns headers (e.g. `Proxy-Authorization`) to retry the request with
  - Added `negotiate: true` option that uses the `kerberos` package for automatic Negotiate/SPNEGO auth
  - Added `kerberos` as an optional peer dependency of `proxy-agent-negotiate`
  - Extended the `proxy` test package to support `authenticate: 'negotiate'` mode for mock testing

- 3ebf4b2: Add `proxy` event emission on the request object for all proxy agents. After the proxy connection is established, the request emits a `proxy` event with `{ proxy, socket }` where `proxy` is the proxy URL string. This is useful for debugging and logging which proxy was used for a connection.

### Patch Changes

- 1852c75: Fix socket event race condition by deferring `socket.resume()` via `setImmediate()`, ensuring HTTP client machinery has time to attach data listeners before data starts flowing
- Updated dependencies [84e85ed]
  - proxy-agent-negotiate@1.1.0

## 9.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction
- Updated dependencies [ca12148]
- Updated dependencies [7d12b51]
- Updated dependencies [7ca27d0]
  - agent-base@9.0.0

## 8.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Patch Changes

- Updated dependencies [9c92c09]
  - agent-base@8.0.0

## 7.0.6

### Patch Changes

- 913a49a: Only overwrite servername in tls connect when host is not an IP address
- Updated dependencies [1699a09]
  - agent-base@7.1.2

## 7.0.5

### Patch Changes

- 5908e84: Remove `net.isIP()` check for TLS `servername`

## 7.0.4

### Patch Changes

- b88ab46: Import `url` instead of `node:url` 🤷‍♂️

## 7.0.3

### Patch Changes

- c3c405e: Add missing `URL` type import

## 7.0.2

### Patch Changes

- e625d10: Support SNI for proxy servers

## 7.0.1

### Patch Changes

- 23fe1e3: Correct the header parsing logic to stop before the response content to avoid generating an exception.

## 7.0.0

### Major Changes

- b3860aa: Remove `secureProxy` getter

  It was not meant to be a public property. If you were using it, just use `agent.proxy.protocol === 'https:'` instead.

## 6.2.1

### Patch Changes

- 0b8a0b7: Properly reject errors during proxy `CONNECT` response

## 6.2.0

### Minor Changes

- 8ff9faa: "headers" option can now be a function

### Patch Changes

- Updated dependencies [66b4c63]
  - agent-base@7.0.2

## 6.1.0

### Minor Changes

- fd6209c: Emit "proxyConnect" event on HTTP `request` object (part of #153)
- c573dbe: Emit "proxyConnect" event on Agent instance

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45
- Updated dependencies [7674748]
  - agent-base@7.0.1

## 6.0.0

### Major Changes

- d99a7c8: Major version bump for all packages
  - ⚠️ This is a breaking change! The `HttpsProxyAgent` constructor argument has been split into two arguments.

#### Upgrading from 5.x to 6.x

In version 5.x, the `HttpsProxyAgent` constructor took a single argument of either (A) a `string`, or (B) an object matching the output of
the [deprecated `url.parse()` method](https://nodejs.org/docs/latest-v14.x/api/url.html#url_url_parse_urlstring_parsequerystring_slashesdenotehost)
_and_ various extra options.

Now the constructor takes two _separate_ arguments:

- Argument 1: Either (A) a `string`, or (B) a [WHATWG `URL` object](https://nodejs.org/docs/latest-v14.x/api/url.html#url_the_whatwg_url_api)
- Argument 2 (optional): An object with standard [`http.Agent`](https://nodejs.org/docs/latest-v14.x/api/url.html#url_the_whatwg_url_api),
  `net.TcpNetConnectOpts`, and `tls.ConnectionOptions` properties and/or custom options supported by this package.

If you were using an object argument in 5.x, you'll need to change the first argument to match the structure of the `URL` class, and move
any other options to the second argument.

5.x usage:

```ts
const agent = new HttpsProxyAgent({
  protocol: 'https:',
  host: 'myproxy.mydomain.com'
  port: '1234',
  auth: 'proxyUser:proxyPass',
  timeout: 1000,
  headers: { 'trace', 'foo' }
});
```

Updated 6.x usage:

```ts
const agent = new HttpsProxyAgent(
  'https://proxyUser:proxyPass@myproxy.mydomain.com:1234',
  {
    timeout: 1000,
    headers: { 'trace', 'foo' }
  }
);
```

### Minor Changes

- 4333067: Add support for core `keepAlive: true`

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
- 06775a8: Add test for `rejectUnauthorized: false` missing on request options
- Updated dependencies [c169ced]
- Updated dependencies [d99a7c8]
- Updated dependencies [4333067]
  - agent-base@7.0.0
