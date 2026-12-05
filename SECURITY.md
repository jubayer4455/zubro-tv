# Security

Please report vulnerabilities privately via GitHub → **Security → Report a vulnerability**. Don't open a public issue.

## Design summary

| Area | Protection |
|---|---|
| Personal data | No accounts. Sessions/passwords (e.g. ICC `?session=`) stay on the device. `stripSecrets()` removes them before anything is shared, and the directory strips them again. |
| Hub (PC) | Answers only RFC1918/loopback clients. Fetches only `http(s)` BDIX-style URLs. Blocks loopback, link-local, metadata, multicast and IPv6 literals. Re-validates **after DNS resolution** and on **every redirect hop**. 64 KB request / 8 MB response / 30 s limits. Static files are path-traversal safe. |
| Directory | Input validation and length caps, 32 KB bodies, per-IP rate limits, salted SHA-256 IP hashes (raw IPs never stored), two independent confirmations before "verified", report threshold auto-hides, constant-time admin token check, strict security headers & CSP on HTML. |
| App | Server pages are parsed as text with regex (no `innerHTML`, no `eval`). Only video extensions are listed as playable. External players get a URL, never a file. |
| Supply chain | Lockfile + `npm ci` in CI, minimal dependencies, no analytics SDKs. |
