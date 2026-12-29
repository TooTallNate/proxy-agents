# get-uri

## 6.0.6

### Patch Changes

- 52f5f0f: Update `basic-ftp` to v6.2.8, which fixes several denial-of-service issues in parsing FTP server responses and directory listings that are not fixed in `basic-ftp` v5. Like v6 of `basic-ftp` itself, `ftp:` URLs no longer follow a server that names a different host for the data connection, which protects against FTP bounce attacks.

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
