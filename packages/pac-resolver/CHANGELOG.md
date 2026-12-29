# pac-resolver

## 9.0.4

### Patch Changes

- 1652e8c: Pass an IPv6 address to `FindProxyForURL()` as `host` without the surrounding brackets, so that checks such as `host == "::1"` match
- 4c1e829: Fix `timeRange()` always returning `false` for a range that crosses midnight, such as `timeRange(22, 0, 6, 0)`
- 9b41f02: Implement the `dateRange()` PAC function, which always returned `false`

## 9.0.3

### Patch Changes

- 0322219: Require `quickjs-wasi` 3.11.0 or newer (was 3.0.0). The 3.x releases since then fix bugs these packages can hit while running PAC files: values like `false` and `null` passed into the VM could be corrupted (3.0.1), disposing a host-callback argument could double-free and corrupt the heap (3.3.1), deep recursion in a PAC file could overflow the WebAssembly stack instead of throwing (3.6.2), and the unused resolver of every promise returned from `dnsResolve()` or `isResolvable()` stayed alive until the VM was disposed (3.6.3).
- Updated dependencies [8f52e89]
- Updated dependencies [060ee0c]
- Updated dependencies [0322219]
  - degenerator@7.0.3

## 9.0.2

### Patch Changes

- 0f80493: Update `quickjs-wasi` to v3.0.0. WASM bytes are now explicitly loaded via `readFile()` instead of relying on implicit filesystem I/O.
- Updated dependencies [0f80493]
  - degenerator@7.0.2

## 9.0.1

### Patch Changes

- 16a7c8a: Update QuickJS integration for `quickjs-wasi` v2.2.0. This removes deprecated `unwrapResult()` / `dispose(false)` usage and avoids duplicate sandbox host callback registration when recompiling PAC resolvers.
- Updated dependencies [16a7c8a]
  - degenerator@7.0.1

## 9.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction
- Updated dependencies [7d12b51]
- Updated dependencies [7ca27d0]
  - degenerator@7.0.0

## 8.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Minor Changes

- b1509d8: Replace `@tootallnate/quickjs-emscripten` with `quickjs-wasi` for running sandboxed PAC file code. `quickjs-wasi` is a lighter-weight QuickJS WASM runtime built on quickjs-ng with WASI reactor mode. The `compile()` function now takes a `QuickJS` instance directly instead of `QuickJSWASMModule`, and `createPacResolver()` / `pac-proxy-agent` are updated accordingly.

### Patch Changes

- Updated dependencies [9c92c09]
- Updated dependencies [b1509d8]
  - degenerator@6.0.0

## 7.0.1

### Patch Changes

- a954da3: fix [GHSA-78xj-cgh5-2h22](https://github.com/advisories/GHSA-78xj-cgh5-2h22) vulnerability

## 7.0.0

### Major Changes

- f1f3220: Use `quickjs-emscripten` instead of `vm2` to execute PAC file code

### Patch Changes

- Updated dependencies [f1f3220]
  - degenerator@5.0.0

## 6.0.2

### Patch Changes

- 0fe8b72: Update dependencies
- Updated dependencies [7008a93]
  - degenerator@4.0.4

## 6.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45
- Updated dependencies [7674748]
  - degenerator@4.0.1

## 6.0.0

### Major Changes

- d99a7c8: Major version bump for all packages

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
- Updated dependencies [c169ced]
- Updated dependencies [d99a7c8]
  - degenerator@4.0.0
