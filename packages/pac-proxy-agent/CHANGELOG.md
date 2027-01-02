# pac-proxy-agent

## 9.1.6

### Patch Changes

- Updated dependencies [58fa6aa]
- Updated dependencies [f9a073f]
  - get-uri@8.0.6

## 9.1.5

### Patch Changes

- Updated dependencies [9767b18]
  - get-uri@8.0.5
  - http-proxy-agent@9.1.1
  - https-proxy-agent@9.1.2
  - socks-proxy-agent@10.1.1

## 9.1.4

### Patch Changes

- Updated dependencies [6cf1dc8]
  - https-proxy-agent@9.1.2

## 9.1.3

### Patch Changes

- dc904b3: Keep the previous PAC resolver usable when a reloaded PAC file fails to compile
- Updated dependencies [1652e8c]
- Updated dependencies [4c1e829]
- Updated dependencies [9b41f02]
- Updated dependencies [df6f925]
  - pac-resolver@9.0.4
  - get-uri@8.0.4
  - http-proxy-agent@9.1.1
  - https-proxy-agent@9.1.1
  - socks-proxy-agent@10.1.1

## 9.1.2

### Patch Changes

- 060ee0c: Stop a PAC file that never finishes, like one with an endless loop, from blocking the event loop forever. `PacProxyAgent` now interrupts the PAC file's code once it has run for 10 seconds without a break (time spent waiting on async functions like `dnsResolve()` doesn't count), and the request fails with a "PAC file evaluation was interrupted" error. degenerator now rejects a compiled function call when the QuickJS jobs continuing it throw, as an interrupted job does, instead of leaving the call pending forever with an unhandled rejection.
- 1e90fc1: Pass the real target host to `FindProxyForURL()` when the request path starts with `//`. The URL was built by resolving `req.path` as a relative URL, so a path like `//other.host/x` made the PAC script see `other.host` as both the URL host and the `host` argument, and pick a proxy for the wrong host. An origin-form path is now appended to the target origin as-is.
- b7cfe41: Include a non-default port in the URL passed to `FindProxyForURL()`. The check that was meant to add the port was always false, so a request to `http://example.com:8080/` reached the PAC script as `http://example.com/`. The port is now in the URL unless it's the default for the protocol, so PAC scripts that match on the port in `url` may now pick a different proxy for those requests.
- 0322219: Require `quickjs-wasi` 3.11.0 or newer (was 3.0.0). The 3.x releases since then fix bugs these packages can hit while running PAC files: values like `false` and `null` passed into the VM could be corrupted (3.0.1), disposing a host-callback argument could double-free and corrupt the heap (3.3.1), deep recursion in a PAC file could overflow the WebAssembly stack instead of throwing (3.6.2), and the unused resolver of every promise returned from `dnsResolve()` or `isResolvable()` stayed alive until the VM was disposed (3.6.3).
- Updated dependencies [c788d8b]
- Updated dependencies [f99ced4]
- Updated dependencies [71f8d87]
- Updated dependencies [890a208]
- Updated dependencies [95929c6]
- Updated dependencies [668a6d1]
- Updated dependencies [bd655c6]
- Updated dependencies [35239c5]
- Updated dependencies [e84aed7]
- Updated dependencies [532b8ea]
- Updated dependencies [1e90fc1]
- Updated dependencies [0322219]
- Updated dependencies [baff202]
- Updated dependencies [ae20d30]
- Updated dependencies [532b8ea]
- Updated dependencies [608198f]
  - agent-base@9.0.1
  - https-proxy-agent@9.1.1
  - get-uri@8.0.3
  - http-proxy-agent@9.1.1
  - pac-resolver@9.0.3
  - socks-proxy-agent@10.1.1

## 9.1.1

### Patch Changes

- 0f80493: Update `quickjs-wasi` to v3.0.0. WASM bytes are now explicitly loaded via `readFile()` instead of relying on implicit filesystem I/O.
- Updated dependencies [0f80493]
- Updated dependencies [84e41e4]
  - pac-resolver@9.0.2
  - get-uri@8.0.2

## 9.1.0

### Minor Changes

- 8487a78: Document and test support for credentials in PAC proxy results (e.g. `PROXY user:pass@host:port`)

### Patch Changes

- ce0243e: Add `sanitizeProxyResultCredentials()` utility to strip embedded credentials from PAC proxy results in debug/error log output, preventing accidental credential leakage.
- Updated dependencies [417f6e9]
- Updated dependencies [1852c75]
- Updated dependencies [d8f2926]
- Updated dependencies [84e85ed]
- Updated dependencies [3ebf4b2]
  - get-uri@8.0.1
  - https-proxy-agent@9.1.0
  - http-proxy-agent@9.1.0
  - socks-proxy-agent@10.1.0

## 9.0.1

### Patch Changes

- 16a7c8a: Update QuickJS integration for `quickjs-wasi` v2.2.0. This removes deprecated `unwrapResult()` / `dispose(false)` usage and avoids duplicate sandbox host callback registration when recompiling PAC resolvers.
- Updated dependencies [16a7c8a]
  - pac-resolver@9.0.1

## 9.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction
- Updated dependencies [4e922b5]
- Updated dependencies [ca12148]
- Updated dependencies [7d12b51]
- Updated dependencies [7ca27d0]
  - get-uri@8.0.0
  - agent-base@9.0.0
  - http-proxy-agent@9.0.0
  - https-proxy-agent@9.0.0
  - pac-resolver@9.0.0
  - socks-proxy-agent@10.0.0

## 8.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Minor Changes

- b1509d8: Replace `@tootallnate/quickjs-emscripten` with `quickjs-wasi` for running sandboxed PAC file code. `quickjs-wasi` is a lighter-weight QuickJS WASM runtime built on quickjs-ng with WASI reactor mode. The `compile()` function now takes a `QuickJS` instance directly instead of `QuickJSWASMModule`, and `createPacResolver()` / `pac-proxy-agent` are updated accordingly.

### Patch Changes

- Updated dependencies [9c92c09]
- Updated dependencies [b1509d8]
  - agent-base@8.0.0
  - http-proxy-agent@8.0.0
  - https-proxy-agent@8.0.0
  - socks-proxy-agent@9.0.0
  - pac-resolver@8.0.0
  - get-uri@7.0.0

## 7.2.0

### Minor Changes

- 9d462b8: Expose `PacProxyAgent.getResolver()` publicly

## 7.1.0

### Minor Changes

- 38760db: Lazily load agents inside pac-proxy-agent

### Patch Changes

- 77c3599: use WHATWG URL class to construct url parameter
- 913a49a: Only overwrite servername in tls connect when host is not an IP address
- e90e2b2: Properly forward WebSocket requests via PAC agents that resolve to HTTP proxies
- Updated dependencies [913a49a]
- Updated dependencies [1699a09]
  - https-proxy-agent@7.0.6
  - socks-proxy-agent@8.0.5
  - agent-base@7.1.2

## 7.0.2

### Patch Changes

- fdeed27: resolve vulnerability in IP package
- 5908e84: Remove `net.isIP()` check for TLS `servername`
- Updated dependencies [fdeed27]
- Updated dependencies [5908e84]
  - socks-proxy-agent@8.0.4
  - https-proxy-agent@7.0.5

## 7.0.1

### Patch Changes

- 1d39f6c: Fix Electron support by using Node.js native URL object
- Updated dependencies [1d39f6c]
- Updated dependencies [e625d10]
  - socks-proxy-agent@8.0.2
  - https-proxy-agent@7.0.2

## 7.0.0

### Major Changes

- f1f3220: Use `quickjs-emscripten` instead of `vm2` to execute PAC file code

### Patch Changes

- Updated dependencies [f1f3220]
  - pac-resolver@7.0.0

## 6.0.4

### Patch Changes

- 999dd9d: Fix `pac+` prefixed protocol URIs

## 6.0.3

### Patch Changes

- Updated dependencies [b3860aa]
  - https-proxy-agent@7.0.0
  - http-proxy-agent@7.0.0

## 6.0.2

### Patch Changes

- bf20b04: Add `servername` to tls connection options when pac-proxy-agent results in DIRECT connection

## 6.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45
- Updated dependencies [fd6209c]
- Updated dependencies [c573dbe]
- Updated dependencies [7674748]
  - https-proxy-agent@6.1.0
  - socks-proxy-agent@8.0.1
  - http-proxy-agent@6.0.1
  - pac-resolver@6.0.1
  - agent-base@7.0.1
  - get-uri@6.0.1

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
  - pac-resolver@6.0.0
  - agent-base@7.0.0
  - get-uri@6.0.0
