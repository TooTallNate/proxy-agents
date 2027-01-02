# get-uri

## 8.0.6

### Patch Changes

- 58fa6aa: Revalidate cached file URIs when a file is replaced or modified while preserving its modification time, instead of incorrectly reporting that the cached content is unchanged.
- f9a073f: Request a cached `http:` or `https:` response again when `no-cache` or `no-store` comes after `max-age` in its `Cache-Control` header

## 8.0.5

### Patch Changes

- 9767b18: Request a cached redirect again instead of throwing `TODO: implement cached redirects!` when it is still fresh
- Updated dependencies [7ac4cb8]
  - data-uri-to-buffer@8.0.2

## 8.0.4

### Patch Changes

- df6f925: Don't modify the options object passed to `getUri()` when following a redirect, which made a later request with the same object fail after an `http:` to `https:` redirect

## 8.0.3

### Patch Changes

- 890a208: Fix unhandled promise rejection in the `ftp:` protocol handler when the data transfer fails after `getUri()` has resolved. The error is now emitted on the returned stream instead of crashing the process.
- 95929c6: Don't send credentials to a different origin when following an HTTP redirect. Before, the `headers` and `auth` options were passed unchanged to every `Location` target, so an `Authorization`, `Cookie` or `Proxy-Authorization` header given for one host was also sent to whatever host it redirected to. On a redirect to a different origin, these headers, the `Host` header and the `auth` option are now left out, the same as `fetch()` does. Same-origin redirects still keep them.
- Updated dependencies [a1f9a9f]
- Updated dependencies [6ca6add]
- Updated dependencies [6ca6add]
- Updated dependencies [90c2279]
  - data-uri-to-buffer@8.0.1

## 8.0.2

### Patch Changes

- 84e41e4: Bumps basic-ftp dependency to v6.2.3 to fix GHSA-c475-qrg2-pj4r (CPU denial of service in the directory-listing parser). basic-ftp v6 no longer follows a PASV response that points at a different host than the control connection.

## 8.0.1

### Patch Changes

- 417f6e9: Bump basic-ftp from 5.2.0 to 5.3.0

## 8.0.0

### Major Changes

- 7d12b51: Set minimum Node.js version to 20

### Patch Changes

- 4e922b5: Bumps basic-ftp dependency to v5.2.0
- 7ca27d0: Simplify package.json exports to remove unnecessary imports restriction
- Updated dependencies [7d12b51]
  - data-uri-to-buffer@8.0.0

## 7.0.0

### Major Changes

- 9c92c09: Convert to ESM. All packages now use `"type": "module"` and compile to ESM output instead of CommonJS.

### Patch Changes

- Updated dependencies [9c92c09]
  - data-uri-to-buffer@7.0.0

## 6.0.5

### Patch Changes

- 0e7dccc: Close the file descriptor handle when there is a cache hit for `file:` protocol

## 6.0.4

### Patch Changes

- 7dc2681: Removed `fs-extra` dependency and implemented its features using native Node.js functionality.

## 6.0.3

### Patch Changes

- c854e4c: Update `fs-extra` to v11
- Updated dependencies [c881a18]
  - data-uri-to-buffer@6.0.2

## 6.0.2

### Patch Changes

- Updated dependencies [52b458f]
  - data-uri-to-buffer@6.0.0

## 6.0.1

### Patch Changes

- 7674748: Update `@types/node` to v14.18.45
- Updated dependencies [7674748]
  - data-uri-to-buffer@5.0.1

## 6.0.0

### Major Changes

- d99a7c8: Major version bump for all packages

### Patch Changes

- c169ced: Convert mocha tests to jest for all packages
- Updated dependencies [c169ced]
- Updated dependencies [d99a7c8]
  - data-uri-to-buffer@5.0.0
