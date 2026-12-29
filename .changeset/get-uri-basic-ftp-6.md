---
'get-uri': patch
---

Update `basic-ftp` to v6.2.8, which fixes several denial-of-service issues in parsing FTP server responses and directory listings that are not fixed in `basic-ftp` v5. Like v6 of `basic-ftp` itself, `ftp:` URLs no longer follow a server that names a different host for the data connection, which protects against FTP bounce attacks.
