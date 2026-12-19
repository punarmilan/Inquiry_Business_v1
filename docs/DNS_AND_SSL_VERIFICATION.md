# DNS and SSL Verification Report

**Verification Date:** 2026-12-19  
**Method:** Live `Resolve-DnsName` (`A`, `AAAA`, `CNAME`) and live `curl.exe` + `.NET SslStream` TLS handshakes from outside sandbox (`BypassSandbox: true`). No DNS records were modified.

---

## 1. Live DNS & TLS Results

| Domain | DNS Record | Resolved IP | HTTP (:80) | HTTPS (:443) Status | TLS Certificate Observed | Verification Status |
| --- | --- | --- | --- | --- | --- | --- |
| `inquiry.business` | `A` | `187.127.132.81` | `301 -> https://inquiry.business/` | `200 OK` (`InquiryExperts`) | `CN=inquiry.business`, Let's Encrypt `YE2`, expires `2027-02-09 18:00:53Z` | `VERIFIED` |
| `www.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://www.inquiry.business/` | `200 OK` (serves directly; missing canonical `301 -> inquiry.business`) | `CN=inquiry.business`, Let's Encrypt `YE2`, expires `2027-02-09 18:00:53Z` | `VERIFIED` (redirect gap noted) |
| `admin.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://admin.inquiry.business/` | `200 OK` (`InquiryExperts Admin`) | `CN=inquiry.business`, Let's Encrypt `YE2`, expires `2027-02-09 18:00:53Z` | `VERIFIED` |
| `api.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://api.inquiry.business/` | **TLS Fail (`SEC_E_WRONG_PRINCIPAL`)** | **Fallback cert `CN=lovenzea.com`** (expires `2027-03-07`); `curl -k` returns LovenZea HTML | `FAILED` |
| `webapi.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://webapi.inquiry.business/` | **TLS Fail (`SEC_E_WRONG_PRINCIPAL`)** | **Fallback cert `CN=lovenzea.com`** (expires `2027-03-07`); `curl -k` returns LovenZea HTML | `FAILED` |
| `staging.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://staging.inquiry.business/` | **TLS Fail (`SEC_E_WRONG_PRINCIPAL`)** | **Fallback cert `CN=lovenzea.com`** (expires `2027-03-07`) | `FAILED` |
| `monitor.inquiry.business` | `A` | `187.127.132.81` | `301 -> https://monitor.inquiry.business/` | **TLS Fail (`SEC_E_WRONG_PRINCIPAL`)** | **Fallback cert `CN=lovenzea.com`** (expires `2027-03-07`) | `FAILED` |
| `app-api.inquiry.business` *(legacy)* | None (`NXDOMAIN`) | — | Resolution failed | Resolution failed | Listed inside `CN=inquiry.business` SANs, absent from DNS | `FAILED` |
| `web-api.inquiry.business` *(legacy)* | None (`NXDOMAIN`) | — | Resolution failed | Resolution failed | Listed inside `CN=inquiry.business` SANs, absent from DNS | `FAILED` |

---

## 2. Root Cause Analysis

1. **Certificate SAN vs DNS Split:** The VPS Let's Encrypt certificate on `CN=inquiry.business` currently lists `inquiry.business`, `www.inquiry.business`, `admin.inquiry.business`, `app-api.inquiry.business`, and `web-api.inquiry.business` — matching the **older** hyphenated API names (`app-api.` / `web-api.`).
2. **Owner DNS Records:** All 7 owner DNS `A` records (`inquiry.business`, `www.inquiry.business`, `api.inquiry.business`, `admin.inquiry.business`, `webapi.inquiry.business`, `staging.inquiry.business`, `monitor.inquiry.business`) propagate cleanly to `187.127.132.81` (no conflicting `AAAA` or `CNAME` records).
3. **Unconfigured Host Edge Vhosts:** Because the VPS outer edge Nginx (`nginx/1.31.10`) does not yet have `server` blocks or SSL SANs for `api.`, `webapi.`, `staging.`, and `monitor.`, TLS falls back to the co-hosted default server certificate (`lovenzea.com`) and serves LovenZea HTML.

---

## 3. Required Remediation on VPS (Pending Owner Approval)

1. **Detect Reverse Proxy Owner First (Read-Only):** Confirm on `187.127.132.81` whether host `nginx` or a co-hosted Docker edge proxy (such as `lovenzea-gateway`) binds ports `80/443`, and preserve all co-hosted sites/certs (`lovenzea.*`, etc.) via timestamped `/etc/nginx` backup before any edit.
2. **Certificate SANs vs DNS Alignment:** Expand the production Let's Encrypt certificate (`certbot certonly`) to include SANs: `inquiry.business`, `www.inquiry.business`, `api.inquiry.business`, `admin.inquiry.business`, `webapi.inquiry.business`, `monitor.inquiry.business`.
3. **Separate Staging Cert (`ie-staging`):** Request Let's Encrypt cert for `staging.inquiry.business` (and add DNS `A` records for `admin.staging.inquiry.business`, `api.staging.inquiry.business`, `webapi.staging.inquiry.business` before requesting SANs for those subdomains, or test staging subdomains via SSH loopback / `--resolve`).
4. **Install Approved Host Vhosts & Rollback Ready:** Install [`deploy/vps/edge.production.conf`](../deploy/vps/edge.production.conf) and [`deploy/vps/edge.staging.conf`](../deploy/vps/edge.staging.conf), validate strictly with `sudo nginx -t` before `sudo systemctl reload nginx` (restoring backup + `nginx -t && systemctl reload nginx` on any failure).
5. **Post-Reload Verification:** Confirm HTTP->HTTPS redirects, canonical `www.inquiry.business` 301 redirect, valid TLS chain, `401` Basic Auth gate on `monitor.inquiry.business` & `staging.inquiry.business`, and HTTP `200` on `api.inquiry.business/health/ready` and `webapi.inquiry.business/health/ready`.
