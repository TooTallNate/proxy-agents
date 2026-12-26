# degenerator

## 7.0.3

### Patch Changes

- 8f52e89: Fix a QuickJS memory leak in functions returned by `compile()`. The value handles created for the call arguments, for values returned from sandbox functions, and for the values that async sandbox functions (like `dnsResolve()` in a PAC file) resolve or reject with were never disposed, so QuickJS memory grew with every call. When an async sandbox function was used, that included a promise object per call. These handles are now released, and memory use stays flat over repeated calls.
- 060ee0c: Stop a PAC file that never finishes, like one with an endless loop, from blocking the event loop forever. `PacProxyAgent` now interrupts the PAC file's code once it has run for 10 seconds without a break (time spent waiting on async functions like `dnsResolve()` doesn't count), and the request fails with a "PAC file evaluation was interrupted" error. degenerator now rejects a compiled function call when the QuickJS jobs continuing it throw, as an interrupted job does, instead of leaving the call pending forever with an unhandled rejection.
- 0322219: Require `quickjs-wasi` 3.11.0 or newer (was 3.0.0). The 3.x releases since then fix bugs these packages can hit while running PAC files: values like `false` and `null` passed into the VM could be corrupted (3.0.1), disposing a host-callback argument could double-free and corrupt the heap (3.3.1), deep recursion in a PAC file could overflow the WebAssembly stack instead of throwing (3.6.2), and the unused resolver of every promise returned from `dnsResolve()` or `isResolvable()` stayed alive until the VM was disposed (3.6.3).

## 7.0.2

### Patch Changes

- 0f80493: Update `quickjs-wasi` to v3.0.0. WASM bytes are now explicitly loaded via `readFile()` instead of relying on implicit filesystem I/O.

## 7.0.1

### Patch Changes

- 16a7c8a: Update QuickJS integration for `quickjs-wasi` v2.2.0. This removes deprecated `unwrapResult()` / `dispose(false)` usage and avoids duplicate sandbox host callback registration when recompiling PAC resolvers.

## 7.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction

## 6.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Minor Changes

- b1509d8: Replace `@tootallnate/quickjs-emscripten` with `quickjs-wasi` for running sandboxed PAC file code. `quickjs-wasi` is a lighter-weight QuickJS WASM runtime built on quickjs-ng with WASI reactor mode. The `compile()` function now takes a `QuickJS` instance directly instead of `QuickJSWASMModule`, and `createPacResolver()` / `pac-proxy-agent` are updated accordingly.

## 5.0.1

### Patch Changes

- a7d4fe5: Update escodegen dependency

## 5.0.0

### Major Changes

- f1f3220: Use `quickjs-emscripten` instead of `vm2` to execute PAC file code

## 4.0.4

### Patch Changes

- 7008a93: Update dependencies to fix ReDoS vulnerability

## 4.0.3

### Patch Changes

- 8e92eb8: Update `vm2` dependency to v3.9.19

## 4.0.2

### Patch Changes

- 9326064: Use `util.types.isRegExp()` to fix deprecation warning

## 4.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45

## 4.0.0

### Major Changes

- d99a7c8: Major version bump for all packages

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
