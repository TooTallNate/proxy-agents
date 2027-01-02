# proxy-agent

## 8.0.8

### Patch Changes

- pac-proxy-agent@9.1.6

## 8.0.7

### Patch Changes

- http-proxy-agent@9.1.1
- https-proxy-agent@9.1.2
- pac-proxy-agent@9.1.5
- socks-proxy-agent@10.1.1

## 8.0.6

### Patch Changes

- Updated dependencies [6cf1dc8]
  - https-proxy-agent@9.1.2
  - pac-proxy-agent@9.1.4

## 8.0.5

### Patch Changes

- Updated dependencies [dc904b3]
  - pac-proxy-agent@9.1.3
  - http-proxy-agent@9.1.1
  - https-proxy-agent@9.1.1
  - socks-proxy-agent@10.1.1

## 8.0.4

### Patch Changes

- 1e90fc1: Pass the real request URL to `getProxyForUrl()` when the request path starts with `//`. The URL was built by resolving `req.path` as a relative URL against the `Host` header, so a path like `//other.host/x` produced `http://other.host/x`, and the proxy (or `NO_PROXY`) decision was made for the wrong host. An origin-form path is now appended to the origin verbatim, the same way Node.js sends it.
- Updated dependencies [c788d8b]
- Updated dependencies [f99ced4]
- Updated dependencies [71f8d87]
- Updated dependencies [668a6d1]
- Updated dependencies [bd655c6]
- Updated dependencies [35239c5]
- Updated dependencies [e84aed7]
- Updated dependencies [532b8ea]
- Updated dependencies [1e90fc1]
- Updated dependencies [060ee0c]
- Updated dependencies [1e90fc1]
- Updated dependencies [b7cfe41]
- Updated dependencies [0322219]
- Updated dependencies [baff202]
- Updated dependencies [ae20d30]
- Updated dependencies [532b8ea]
- Updated dependencies [608198f]
  - agent-base@9.0.1
  - https-proxy-agent@9.1.1
  - http-proxy-agent@9.1.1
  - pac-proxy-agent@9.1.2
  - socks-proxy-agent@10.1.1

## 8.0.3

### Patch Changes

- Updated dependencies [0f80493]
  - pac-proxy-agent@9.1.1

## 8.0.2

### Patch Changes

- Updated dependencies [1852c75]
- Updated dependencies [d8f2926]
- Updated dependencies [84e85ed]
- Updated dependencies [8487a78]
- Updated dependencies [3ebf4b2]
- Updated dependencies [ce0243e]
  - https-proxy-agent@9.1.0
  - http-proxy-agent@9.1.0
  - pac-proxy-agent@9.1.0
  - socks-proxy-agent@10.1.0

## 8.0.1

### Patch Changes

- Updated dependencies [16a7c8a]
  - pac-proxy-agent@9.0.1

## 8.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 0e639d4: chore: update `proxy-from-env` to fix DEP0169
- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction
- Updated dependencies [ca12148]
- Updated dependencies [7d12b51]
- Updated dependencies [7ca27d0]
  - agent-base@9.0.0
  - http-proxy-agent@9.0.0
  - https-proxy-agent@9.0.0
  - pac-proxy-agent@9.0.0
  - socks-proxy-agent@10.0.0

## 7.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Patch Changes

- Updated dependencies [9c92c09]
- Updated dependencies [b1509d8]
  - agent-base@8.0.0
  - http-proxy-agent@8.0.0
  - https-proxy-agent@8.0.0
  - socks-proxy-agent@9.0.0
  - pac-proxy-agent@8.0.0

## 6.5.0

### Minor Changes

- 85b10b3: Lazily load agents in proxy-agent
- 96b771b: Include ClientRequest in getProxyForUrl parameters for additional flexibility

### Patch Changes

- ad68f63: Dispose of Agent instances in cache correctly
- Updated dependencies [38760db]
- Updated dependencies [77c3599]
- Updated dependencies [913a49a]
- Updated dependencies [1699a09]
- Updated dependencies [e90e2b2]
  - pac-proxy-agent@7.1.0
  - https-proxy-agent@7.0.6
  - socks-proxy-agent@8.0.5
  - agent-base@7.1.2

## 6.4.0

### Minor Changes

- e7e0e56: Allow `getProxyForUrl()` option to return a Promise

### Patch Changes

- Updated dependencies [c3c405e]
  - http-proxy-agent@7.0.1
  - https-proxy-agent@7.0.3

## 6.3.1

### Patch Changes

- 1d39f6c: Fix Electron support by using Node.js native URL object
- Updated dependencies [1d39f6c]
- Updated dependencies [e625d10]
  - socks-proxy-agent@8.0.2
  - pac-proxy-agent@7.0.1
  - https-proxy-agent@7.0.2

## 6.3.0

### Minor Changes

- f1f3220: Use QuickJS version of `pac-proxy-agent`

### Patch Changes

- Updated dependencies [f1f3220]
  - pac-proxy-agent@7.0.0

## 6.2.2

### Patch Changes

- 999dd9d: Fix `pac+` prefixed protocol URIs
- Updated dependencies [999dd9d]
  - pac-proxy-agent@6.0.4

## 6.2.1

### Patch Changes

- 4a45593: Fix WebSocket connections over "http"/"https" proxies
- Updated dependencies [b3860aa]
  - https-proxy-agent@7.0.0
  - http-proxy-agent@7.0.0
  - pac-proxy-agent@6.0.3

## 6.2.0

### Minor Changes

- 0bbe335: Support for `getProxyForUrl` option, to provide proxy address dynamically per different URLs

### Patch Changes

- Updated dependencies [bf20b04]
  - pac-proxy-agent@6.0.2

## 6.1.2

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45
- Updated dependencies [fd6209c]
- Updated dependencies [c573dbe]
- Updated dependencies [7674748]
  - https-proxy-agent@6.1.0
  - socks-proxy-agent@8.0.1
  - http-proxy-agent@6.0.1
  - pac-proxy-agent@6.0.1
  - agent-base@7.0.1

## 6.1.1

### Patch Changes

- f30ed32: Use `HttpProxyAgent` for "http" and `HttpsProxyAgent` for "https"

## 6.1.0

### Minor Changes

- 9a90063: Add support for `httpAgent` and `httpsAgent` options

## 6.0.0

### Major Changes

- d99a7c8: Major version bump for all packages

### Minor Changes

- 4333067: Add support for core `keepAlive: true`

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
- Updated dependencies [c169ced]
- Updated dependencies [d99a7c8]
- Updated dependencies [4333067]
- Updated dependencies [06775a8]
  - https-proxy-agent@6.0.0
  - socks-proxy-agent@8.0.0
  - http-proxy-agent@6.0.0
  - pac-proxy-agent@6.0.0
  - agent-base@7.0.0
