# agent-base

## 9.0.1

### Patch Changes

- c788d8b: Emit an `error` event on the request when `connect()` resolves without a socket. Before, resolving to `undefined` or `null` threw a `TypeError` inside the internal promise chain, so the request never got a socket or an error and the process got an unhandled rejection. Any other error thrown while handing the returned socket to the request is now passed to the request as well.
- f99ced4: Dispatch queued requests after an asynchronous connection attempt fails.

## 9.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- ca12148: Fix: use duck typing for agent detection in createSocket to prevent silent hang with non-http.Agent agents like tunnel-agent's TunnelingAgent
- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction

## 8.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

## 7.1.4

### Patch Changes

- a6fe3fd: Fix compatibility with `@types/node@20.19.2`.

## 7.1.3

### Patch Changes

- 12bbc08: Remove unused `debug` dependency.

## 7.1.2

### Patch Changes

- 1699a09: Handle exceptions caused by Agent.addRequest()

## 7.1.1

### Patch Changes

- e62863c: Synchronously update internal sockets length so `http.Agent` pooling is used

## 7.1.0

### Minor Changes

- da699b1: Add `isSecureEndpoint()` as an instance method

## 7.0.2

### Patch Changes

- 66b4c63: Allow for never relying on stack trace

## 7.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45

## 7.0.0

### Major Changes

- d99a7c8: Major version bump for all packages
  - ⚠️ This is a breaking change! In version 6.x, this package had a default export of a function that could be used to construct an
    `http.Agent`. Now this default export has been removed, instead there is a named export for the `Agent` abstract class. See the
    [README](README.md) for details on how to use the abstract class.

### Minor Changes

- 4333067: Add support for core `keepAlive: true`

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
