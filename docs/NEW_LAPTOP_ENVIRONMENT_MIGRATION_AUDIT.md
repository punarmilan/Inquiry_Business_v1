# New Laptop Environment & Migration Audit — InquiryExperts

**Audit Date:** 2026-12-18 (IST)  
**Mode:** Read-only audit (no source code modified, nothing installed, nothing overwritten or deleted, no uncommitted changes discarded, no secrets exposed)  
**Previous Project Path:** `E:/Worknai Projects/InquiryExperts`  
**Current Project Path:** `C:/Worknai Project/Inquiry_Business_v1`

---

## Executive Summary

The repository and Phase 12A / Step 12B security & scalability code migrated cleanly with **intact Git history**, **zero broken references to `E:/Worknai Projects/InquiryExperts` in active source/scripts**, and **fast live backend responses** (`29–156 ms` over IPv4).

However, this new laptop is **missing almost all infrastructure, container, observability, and native Android/Java toolchains**, is experiencing **high memory pressure** (`3.79 GB` free RAM, only `1.31 GB` free virtual memory), has a **failed Docker Desktop install** due to `VirtualMachinePlatform` being disabled, has a **stale `mobile/backend` process** running pre-edit code, and has **uncommitted UI/animation changes** (multiple simultaneous looping `LottieView`s, nested horizontal `ScrollView`s with `stickyHeaderIndices`, tab-bar animation calls during render, and duplicate `/cities` calls) that are strong contributors to mobile app lag/hanging.

---

## 1. System Hardware & Windows Configuration

| Item | Current Value | Status | Notes |
| --- | --- | --- | --- |
| **OS** | Microsoft Windows 11 Pro (`10.0.26300`, Build `26300`, 64-bit) | Working | Current build; timezone `India Standard Time` |
| **CPU** | Intel(R) Core(TM) i9-10885H @ 2.40 GHz (`8` cores / `16` logical) | Working | Plenty of compute headroom |
| **Physical RAM** | `15.78 GB` total / **`3.79 GB` free** | **Constrained** | ~76% utilized; `Memory Compression` holds `2.3 GB` |
| **Virtual Memory** | `20.42 GB` total / **`1.31 GB` free** | **Critical** | Near commit limit — causes swapping/stuttering/hangs under dev tools |
| **Disk (`C:`)** | NTFS `476.01 GB` total / `334.64 GB` free (`29.7%` used) | Working | Strong headroom |
| **Last Boot** | `2026-12-13 15:21:30` | OK | ~5 days uptime |
| **Power Scheme** | `Balanced` (AC plugged in, battery `100%`) | Suboptimal | `High Performance` / `Best Performance` helps Metro/Node bursts |
| **Hypervisor** | `HypervisorPresent: True` (`VirtFirmware: False`) | Partial | Windows hypervisor active, but `VirtualMachinePlatform` feature is **not enabled** (per Docker installer log) |
| **Long Paths (`LongPathsEnabled`)** | `0` (Disabled) | **Misconfigured** | Windows 260-char path limit breaks Android Gradle / React Native native builds |
| **Developer Mode** | Unset / Disabled | **Missing** | Recommended for symlinks and React Native/Expo Windows workflows |
| **Network (`Wi-Fi`)** | `WorknAi-5G` · IPv4 `192.168.1.73/24` · Category: **`Public`** | **Note** | Windows Firewall enabled on all profiles; 2 inbound `Allow` rules exist for `Node.js JavaScript Runtime` on `Public` |
| **Windows Defender (`MsMpEng`)** | Running (`345.1 MB` RAM) | Unverified | Exclusions require Administrator privileges to inspect; real-time scanning slows `node_modules`/Metro I/O |

### Top Memory Consumers at Audit Time

| Process | PID | Working Set | CPU (s) |
| --- | ---: | ---: | ---: |
| `Memory Compression` | `3096` | `2,326.6 MB` | `0.0` |
| `chrome` (top 5 processes combined) | various | `1,709.6 MB` | `1,879.9` |
| `MsMpEng` (Defender) | `6512` | `345.1 MB` | — |
| `explorer` | `10956` | `309.3 MB` | `690.3` |
| `agy` | `12428` | `276.3 MB` | `105.0` |
| `Code` (2 main processes shown) | `20344`, `20092` | `533.1 MB` | `899.5` |
| `WhatsApp.Root` | `10204` | `241.9 MB` | `77.2` |
| `msedgewebview2` | `1820` | `219.3 MB` | `203.1` |
| `dwm` | `1936` | `206.0 MB` | — |

---

## 2. Git Repository & Project Integrity

| Check | Result |
| --- | --- |
| **Branch** | `main` tracking `origin/main` |
| **HEAD Commit** | `d3d6437` — `feat: stitch home/services UI, skeleton loaders, and CI/CD Redis hardening` |
| **Remote (`origin`)** | `https://github.com/punarmilan/Inquiry_Business_v1.git` |
| **Connectivity Integrity (`git fsck --connectivity-only`)** | Clean (no errors) |
| **Worktrees** | Single worktree: `C:/Worknai Project/Inquiry_Business_v1` |
| **Submodules (`.gitmodules`)** | None (`False`). Note: `git submodule status` failed inside sandbox with MSYS `0xC0000022` (sandbox restriction, not repo corruption). |
| **Stashes** | None |
| **Uncommitted Changes** | **28 modified files + 2 untracked files** (`mobile/backend/src/services/geoIndexService.js`, `mobile/frontend/src/utils/homeSeason.ts`) — **all preserved untouched** |
| **Old Path References (`E:/Worknai`)** | **0 matches** in active source, scripts, `monitoring/`, `nginx/`, `docker-compose*.yml`, or `.github/`. Only present in historical report docs (e.g. `docs/PHASE12A_STEP12B_SECURITY_VERIFICATION_REPORT.md`). |
| **Hardcoded Test Workspace Paths** | **5 Phase 12 scripts** still reference `C:/InquiryExperts-TestWorkspace` (`admin-monitoring.e2e.cjs`, `paired-native-smoke.cjs`, `storage-verification.cjs`, `summarize-storage-results.cjs`, `security-concurrency.test.cjs`). |
| **Stray File Found** | `mobile/frontend/-w` (`109` bytes, `2026-12-18 11:47:25`) contains a JSON health response from `Website backend` (looks like an accidental `curl -w` redirect — left untouched). |

---

## 3. What Is Installed and Working

| Tool / Component | Version / Detail | Location / Evidence |
| --- | --- | --- |
| **Node.js** | `v26.15.1` | `C:\Program Files\nodejs\node.exe` *(see compatibility note below)* |
| **npm / npx** | `11.21.3` | `C:\Program Files\nodejs\npm.ps1` |
| **Git** | `2.56.1.windows.2` | `C:\Program Files\Git\cmd\git.exe` |
| **winget** | `v1.30.320` | `C:\Users\ADMIN\AppData\Local\Microsoft\WindowsApps\winget.exe` |
| **MongoDB (Repo-local binary)** | `mongod.exe` (`169 MB`) | `.local-mongo\bin\mongod.exe` (running on `127.0.0.1:27017`) |
| **curl** | Present | Available in shell |
| **MongoDB Atlas (Live)** | `punebus.gvc7kqy.mongodb.net` / DB `kaamsaathi` | Both backends report `database: "ok"` on `/health/ready` |
| **Mobile Backend API** | Port `5000` (`0.0.0.0`) | `UP` (`200`, `32–111 ms`) |
| **Website Backend API** | Port `5001` (`::`) | `UP` (`200`, `32 ms`) |
| **Admin Frontend (Vite)** | Port `5173` (`::1`) | `UP` (`200`, `35 ms`) |
| **Expo Metro Bundler** | Port `8081` (`::`) | `UP` (`200`, `28 ms`) |
| **Installed `node_modules`** | `mobile/backend`, `mobile/frontend`, `website/backend`, `website/admin-frontend` | `npm ls --depth=0` reports **0 missing/invalid deps**; both `vendor/inquiryexperts-cache-core-1.0.0.tgz` tarballs present; `expo.cmd` & `vite.cmd` present |
| **Android Signing Credentials** | `mobile/frontend/credentials/` present | Directory migrated intact (not read/exposed) |
| **Windows Firewall (Node.js)** | 2 inbound `Allow` rules on `Public` | Covers `Node.js JavaScript Runtime` on current `Public` Wi-Fi profile |

---

## 4. What Is Missing

### System Tools, Runtimes & Infrastructure

| Component | Status | Impact |
| --- | --- | --- |
| **WSL2** | **MISSING** (`wsl --status`: not installed) | Blocks Docker Desktop WSL2 engine and Linux containers |
| **VirtualMachinePlatform** | **Disabled** (confirmed in Docker install log) | Caused Docker Desktop `4.103.0` installer failure at `2026-12-18 17:00:43` |
| **Docker Desktop & Docker Compose** | **MISSING** (only `C:\Users\ADMIN\AppData\Local\Docker\install-log.txt` exists) | Blocks local Redis, Nginx, Prometheus, Grafana, Alertmanager, and Compose builds |
| **MongoDB (Global / `mongosh`)** | **MISSING** (`mongod`, `mongosh`, `mongo` not in PATH; `C:\Program Files\MongoDB` absent) | Only repo-local `.local-mongo\bin\mongod.exe` exists; no `mongosh` CLI |
| **Redis (`redis-server`, `redis-cli`)** | **MISSING** (port `6379` closed) | Distributed cache, Socket.IO Redis adapter, and Redis rate-limit store unavailable locally |
| **Nginx** | **MISSING** (port `8088` closed) | Local reverse proxy / gateway (`nginx/nginx.conf`) unavailable |
| **Prometheus** | **MISSING** (port `9090` closed) | Local metrics scraping unavailable |
| **Grafana** | **MISSING** (port `3000` closed) | Local monitoring dashboards unavailable |
| **Alertmanager** | **MISSING** (port `9093` closed) | Local alert routing unavailable |
| **Java (`java`, `javac`, `JAVA_HOME`)** | **MISSING** | Blocks local Android Gradle / APK / dev-client builds |
| **Android Studio / SDK / `sdkmanager` / `ANDROID_HOME` / `ANDROID_SDK_ROOT`** | **MISSING** | Blocks local Android builds and emulator |
| **ADB (`adb`)** | **MISSING** | Blocks USB `adb reverse tcp:5000 tcp:5000`, `adb devices`, and live `logcat` diagnostics |
| **Gradle (`gradle`, `GRADLE_HOME`)** | **MISSING** | Blocks local native builds |
| **Watchman** | **MISSING** | Optional on Windows; Metro uses Node watcher fallback |
| **Ollama** | **MISSING** (port `11434` closed) | `mobile/backend/.env` configures `OLLAMA_BASE_URL=http://127.0.0.1:11434` (`llama3.2:3b`); local AI chat backend unavailable |
| **pnpm / yarn** | **MISSING** | Not required (all packages use `npm` + `package-lock.json`) |
| **Real Python** | Windows Store stub only | Not required for core Node/Expo stack |

### Project Dependencies & Folders Missing

| Item | Status | Notes |
| --- | --- | --- |
| **`website/frontend/node_modules`** | **MISSING** | All 21 dependencies listed as `UNMET` by `npm ls` (`package-lock.json` is present) |
| **Root `node_modules`** | Absent | Root `package.json` + `package-lock.json` exist; check before running root scripts |
| **`mobile/frontend/android/` & `ios/`** | Absent | Prebuild/CNG folders not present locally (expected for managed/EAS or fresh `expo prebuild`) |
| **`mobile/frontend/.env.example`** | Absent | Only `.env` exists |
| **Global `NODE_ENV`** | Unset | Fine — backends load `.env` / `.env.local` directly |

---

## 5. What Is Incorrectly Configured

1. **Node.js `v26.15.1` Compatibility Risk**
   - Installed versions & declared `engines`:
     - `expo@57.0.22`: `engines: {}` (no declaration; Expo SDK 57 typically targets Node 22/24 LTS)
     - `react-native@0.86.3`: `^20.19.4 || ^22.13.0 || ^24.3.0 || >= 25.0.0` (compatible)
     - `react@19.2.3`: `>=0.10.0` (compatible)
     - `mongoose@8.24.2`: `>=16.20.1` (compatible)
     - `redis@6.4.0`: `>=20.0.0` (compatible)
   - Running bleeding-edge Node `v26.15.1` is untested against all native/CLI scripts (recommend switching to Node `22 LTS` or `24 LTS` if unexpected CLI/bundling issues appear).

2. **`LongPathsEnabled = 0` & Developer Mode Disabled**
   - Will break React Native / Expo Android Gradle builds once Android SDK is installed.

3. **Docker Desktop Installer Prerequisite Failure**
   - Log: `C:\Users\ADMIN\AppData\Local\Docker\install-log.txt` (`Docker Desktop 4.103.0`, failed at `2026-12-18 17:00:43` IST).
   - Error: `Required Windows features are not enabled: VirtualMachinePlatform` during per-user installation.

4. **Stale `mobile/backend` Process (PID `19724`)**
   - Started at `2026-12-18 16:01:03` — **before** recent edits to `mobile/backend/src/controllers/commerceController.js`.
   - Verified: `/settings` returns `"offers.planPurchasesOnHold": true`, but `/plans` does **not** return `purchasesOnHold` yet.

5. **Expo Launched via `npx expo start -c` Instead of `npm start`**
   - Current process (PID `25248`): `expo start -c`, bypassing `mobile/frontend/scripts/start-expo.cjs` (which handles `expo-dev-client` selection, Wi-Fi LAN prioritization over virtual adapters, and automatic `adb reverse tcp:5000 tcp:5000` keep-alive).

6. **Unnecessary Running Local `mongod.exe` (PID `22448`)**
   - Repo-local `.local-mongo\bin\mongod.exe` has been running on `127.0.0.1:27017` since `13:37:45`, even though **both** `mobile/backend/.env` and `website/backend/.env` now point to MongoDB Atlas (`kaamsaathi`).

7. **Environment Variable Gaps (Values Redacted)**

| File | Finding |
| --- | --- |
| `mobile/backend/.env` | `MONGO_URI` → live Atlas `kaamsaathi`; `REDIS_ENABLED` / `REDIS_*` absent (defaults to disabled/bypass); `RAZORPAY_WEBHOOK_SECRET` absent; `FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET` empty; `DISABLE_RATE_LIMIT=true` (dev-only; safely ignored in production); `OLLAMA_BASE_URL=http://127.0.0.1:11434` points to missing Ollama service |
| `mobile/backend/.env.local` | Sets `NODE_ENV=development` and `OTP_DELIVERY_PROVIDER=demo` |
| `mobile/frontend/.env` | `GOOGLE_MAPS_API_KEY_ANDROID`, `GOOGLE_MAPS_API_KEY_IOS`, `GOOGLE_WEB_CLIENT_ID` set; `EXPO_PUBLIC_API_BASE_URL` unset (auto-derives `http://<hostUri>:5000` in `__DEV__`); `GOOGLE_IOS_URL_SCHEME`, `FACEBOOK_APP_ID`, `FACEBOOK_CLIENT_TOKEN` empty |
| `website/backend/.env` | Created during earlier step — `PORT=5001`, `MONGO_URI` → live Atlas `kaamsaathi`, distinct 64-char JWT secrets, `GOOGLE_MAPS_SERVER_API_KEY` set, `CORS_ORIGIN=http://localhost:5173,http://localhost:5174` |
| `website/admin-frontend/.env` | Created during earlier step — `VITE_API_BASE_URL=http://localhost:5001` |

8. **IPv4-Only Bind on Port `5000`**
   - `mobile/backend` binds `0.0.0.0:5000` (IPv4), while `website/backend` binds `::5001`. Windows clients using `http://localhost:5000` incur a ~2-second IPv6 `::1` fallback timeout on the first unpooled connection (IPv4 `127.0.0.1:5000` responds in `29–156 ms`).

9. **Hardcoded `C:/InquiryExperts-TestWorkspace` Paths in 5 Phase 12 Scripts**
   - Scripts will create/read `C:/InquiryExperts-TestWorkspace` rather than a repo-local path (no failure risk if writable, just migrated convention note).

10. **`.build-tools/` Artifacts Present**
    - Contains old logs/installers (`mongodb-server.msi`, `mongodb-server.zip`, `vc_redist.x64.exe`, demo/live/expo logs) — harmless but leftover from setup.

---

## 6. Running Processes & Port Audit

| PID | Parent PID | Start Time | Process | Command / Role | Port | Bind |
| ---: | ---: | --- | --- | --- | ---: | --- |
| `22448` | `24384` | `13:37:45` | `mongod.exe` | `.local-mongo\bin\mongod.exe` (unused since both backends use Atlas) | `27017` | `127.0.0.1` |
| `6544` → `19724` | `10324` | `16:01:02` | `node.exe` | `mobile/backend` (**stale code!**) | `5000` | `0.0.0.0` |
| `8244` → `25248` | `23468` | `16:01:09` | `node.exe` | `expo start -c` (`mobile/frontend`) — CPU `207.3s` | `8081` | `::` |
| `9012` → `22588` | `17636` | `16:23:10` | `node.exe` | `website/backend` (connected to Atlas `kaamsaathi`) | `5001` | `::` |
| `5584` → `17428` | `4256` | `16:23:30` | `node.exe` | `website/admin-frontend` (Vite dev) | `5173` | `::1` |

- **Duplicate server processes:** None (1 instance per port).
- **Port conflicts:** None.
- **Closed expected/optional ports:** `6379` (Redis), `8088` (Nginx), `9090` (Prometheus), `3000` (Grafana), `9093` (Alertmanager), `11434` (Ollama).

---

## 7. Phase 12A & Step 12B Security / Scalability Verification

**Result: Present in repository code (runtime infrastructure stack not installed/running on this laptop).**

| Improvement Area | Verified Present | Evidence |
| --- | --- | --- |
| **Redis Cache & Catalog Fences** | Yes | `packages/cache-core/index.cjs`, `mobile/backend/src/config/redis.js`, `website/backend/src/config/redis.js`, `services/cacheService.js` in both backends (`REDIS_ENABLED` defaults to `false` -> graceful bypass) |
| **Distributed Rate Limiting & Burst Guard** | Yes | `packages/cache-core/rateLimit.cjs`, `burstGuard.cjs`, `config/redisRateLimit.js`, `middleware/rateLimiters.js`, wired into `app.js` in both backends |
| **Socket.IO Redis Adapter** | Yes | `mobile/backend/src/config/redisSocket.js`, `@socket.io/redis-adapter@8.3.0`, `socket/index.js` |
| **DB Pooling, Read Timeout & Monitoring** | Yes | `config/db.js`, `config/dbMonitor.js`, `config/readTimeout.js`, `config/shutdown.js`, `config/observability.js`, `middleware/cacheMetrics.js` in both backends |
| **Input / NoSQL Key Hardening** | Yes | `rejectUnsafeKeys` in `middleware/validate.js` and `app.js` in both backends |
| **Per-token `jti` (Step 12B JWT Collision Fix)** | Yes | `crypto.randomUUID()` verified in both `mobile/backend/src/utils/tokens.js` and `website/backend/src/utils/tokens.js` |
| **Wallet Top-Up & Partial Unique Indexes (Step 12B)** | Yes | `createWalletTopupOrder`, `ensureWalletTopupCredited`, partial unique indexes on `Payment.providerPaymentId` and `WalletTransaction.payment` in both backends |
| **Schema Index Snapshot & Concurrency Test (Step 12B)** | Yes | `scripts/phase12/schema-indexes.json`, `scripts/phase12-step12b/security-concurrency.test.cjs` |
| **Docker, Nginx & Monitoring Stack Configs** | Yes | `docker-compose.yml`, `docker-compose.monitoring.yml`, `nginx/nginx.conf`, `monitoring/` (Prometheus, Alertmanager, Grafana dashboards + host agent/collector scripts) |
| **Phase 12 Docs & CI/CD** | Yes | All `docs/PHASE12A_*.md` reports (including `STEP12A` & `STEP12B`), `.github/workflows/deploy.yml` |
| **Runtime Verification Status** | **Blocked locally** | Docker, WSL2, Redis, Nginx, Prometheus, Grafana, Alertmanager are not installed on this laptop yet |

---

## 8. Confirmed & Suspected Causes of Loading, Lagging & Hanging

### Confirmed Environment & Operational Causes
1. **Severe Virtual/RAM Memory Pressure (Confirmed)**
   - Only `3.79 GB` physical RAM free and **`1.31 GB` free virtual memory** (`Memory Compression` using `2.3 GB`, Chrome ~`1.7 GB+`, VS Code `533 MB`, Defender `345 MB`). Causes paging, Metro slowdowns, editor freezes, and sluggish responses.
2. **Stale `mobile/backend` Process (Confirmed)**
   - PID `19724` started before `commerceController.js` edits, causing mismatch with updated mobile `PlansScreen` / `PlanPaymentSheet` behavior (e.g., missing `purchasesOnHold`, old manual flow for free plans).
3. **Missing `Ollama` (`127.0.0.1:11434`) & `ADB` (Confirmed for affected features)**
   - Any AI Assistant request targeting `OLLAMA_BASE_URL` fails/waits because Ollama is absent.
   - Without `adb`, USB `adb reverse tcp:5000 tcp:5000` cannot run, and `npx expo start -c` skips `scripts/start-expo.cjs`.
4. **IPv6 `localhost` Fallback on Port `5000` (Confirmed)**
   - Calling `http://localhost:5000` on Windows adds `~2s` delay on first connection (vs `29–156 ms` via `127.0.0.1:5000`) because `mobile/backend` listens only on `0.0.0.0`.
5. **Redis Being Offline Is NOT Hanging Backends (Ruled Out)**
   - Verified in `packages/cache-core/index.cjs:24`: `REDIS_ENABLED` defaults to `false`, so backends bypass Redis cleanly with zero timeout stalls.

### Suspected Application/UI Causes (Uncommitted Working-Tree Changes — Not Modified)
1. **Simultaneous Infinite-Loop `LottieView` Animations on Home & Services**
   - `mobile/frontend/src/screens/offers/HomeCampaign.tsx:47` adds an infinite `autoPlay loop` `LottieView` (`marketLights`) alongside headline Lottie, `TrendingFlame`, and `TabArt`, and changes promo tile `UIHomeMedia` from `active={live && i === 0}` to `active={active && live}` on **all** tiles at once.
   - `mobile/frontend/src/screens/services/ServiceUI.tsx:82` adds an infinite `autoPlay loop` `LottieView` (`resizeMode="cover"`) to every Services step header.
2. **Sticky Header + Nested Horizontal `ScrollView`s on Home**
   - `mobile/frontend/src/screens/offers/OffersHomeScreen.tsx:396-405` wraps the entire screen (including `HyperlocalHeader` and nested horizontal `ScrollView`s) inside a vertical `ScrollView` with `stickyHeaderIndices={[1]}` — known to cause Android jank/stutter.
3. **Render-Time Animation Reset in `StitchTabBar`**
   - `mobile/frontend/src/navigation/StitchTabBar.tsx:22` calls `setTabBarHeight()` directly in render, and uncommitted `hideTabBarOnScroll.ts:7-11` now runs `tabBarShift.stopAnimation(); tabBarShift.setValue(0);` on every render.
4. **Duplicate `/cities` Fetches on Services Focus**
   - `ServicesHomeScreen.tsx:39-41` fetches `/cities` (`57.6 KB`), then `refreshStoredLocation()` fetches `/cities` again (`useHyperlocalLocation.ts:204`), plus `getCityAvailability()` and an `AsyncStorage` write on every focus.

### Unable to Verify Directly
- **Live Android device / emulator logs (`logcat`)**: `adb` is not installed.
- **Windows Defender folder exclusions**: `Get-MpPreference` requires Administrator privileges.
- **Exact screen where user observes the freeze**: Needs confirmation (Startup/Home vs Services vs Plans/Post).

---

## 9. Recommended Step-by-Step Environment Restoration Plan

*(No step below has been executed. Wait for explicit approval before running any command.)*

### Step 1 — Free Memory & Fix Immediate Runtime Issues (No Installs)
1. Close unused Chrome tabs / background apps (`WhatsApp`, extra WebViews) to bring free virtual memory well above `4 GB`.
2. Switch Windows Power Plan to **High performance** (or **Best performance** in Settings → System → Power) when running dev builds.
3. Restart **`mobile/backend`** (`Ctrl+C` → `npm start`) so PID `19724` picks up the updated `commerceController.js`.
4. Stop unused local **`mongod.exe`** (PID `22448`) if you intend to keep using MongoDB Atlas (`kaamsaathi`).
5. Restart **`mobile/frontend`** using **`npm start`** (uses `scripts/start-expo.cjs`) rather than raw `npx expo start -c`.

### Step 2 — Enable Windows Developer Prerequisites (Admin PowerShell + Reboot)
1. Enable **Long Paths** (`LongPathsEnabled = 1`) and Windows **Developer Mode**.
2. Enable **WSL2 & Virtual Machine Platform**:
   - Run `wsl --install` (or enable `VirtualMachinePlatform` + `Microsoft-Windows-Subsystem-Linux`), then **reboot**.
3. Optionally add Windows Defender exclusions (Admin) for:
   - `C:\Worknai Project\Inquiry_Business_v1`
   - `%LOCALAPPDATA%\npm-cache`
   - `%USERPROFILE%\.gradle` (after Android setup)

### Step 3 — Install Missing Core Tooling (Manual / Approved)
1. **Docker Desktop** — re-run the installer after Step 2 reboot (choose WSL2 backend). This provides **Redis**, **Nginx**, **Prometheus**, **Grafana**, and **Alertmanager** via `docker-compose.yml` and `docker-compose.monitoring.yml` without installing each separately on Windows.
2. **Java 17 (Temurin / Eclipse Adoptium JDK)** — set `JAVA_HOME` and add `%JAVA_HOME%\bin` to `PATH`.
3. **Android Studio + Android SDK** (`platform-tools` for `adb`, `build-tools`, SDK platform matching Expo SDK 57) — set `ANDROID_HOME` and `ANDROID_SDK_ROOT`, add `%ANDROID_HOME%\platform-tools` to `PATH`.
4. *(Optional)* **Node.js `22 LTS` or `24 LTS`** (via `nvm-windows` or `fnm`) if `v26.15.1` hits any Expo/Metro compatibility quirk.
5. *(Optional)* **`mongosh`** (CLI inspection) and **Ollama** (`llama3.2:3b`, only if testing the local AI assistant feature).

### Step 4 — Restore Missing Workspace Dependencies
1. Install `website/frontend` dependencies (`npm --prefix website/frontend ci`).
2. *(Optional)* Install root dependencies (`npm ci`) only if running root-level tooling/scripts.

### Step 5 — Verify Full Stack & Diagnostics (After Approval)
1. Confirm `adb devices` sees the phone/emulator and run `npm start` in `mobile/frontend` to inspect live JS/native logs.
2. Optionally start local Redis / monitoring stack via Docker Compose (`docker-compose.monitoring.yml`) and re-run Phase 12A/12B verification scripts.
3. Separately decide whether to keep, optimize, or revert the uncommitted Home/Services animation diffs (and whether to remove the stray `mobile/frontend/-w` file).
4. Review `mobile/backend/.env`: decide whether to keep `DISABLE_RATE_LIMIT=true` locally, configure `RAZORPAY_WEBHOOK_SECRET` if testing webhooks, and keep `REDIS_ENABLED=false` locally until Docker Redis is up.

---

*Audit complete. No source files, configs, dependencies, services, or uncommitted changes were modified. Awaiting your approval before making any changes.*
