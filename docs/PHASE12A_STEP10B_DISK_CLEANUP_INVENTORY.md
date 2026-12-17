# Step 10B disk recovery inventory — approval pending

16 December 2026. Read-only measurements; **nothing deleted or moved**. Directory sizes are apparent file sizes, not guaranteed physically reclaimable bytes. Docker values are decimal GB; directory/drive figures use GiB. Do not add nested directories or shared Docker layers twice.

| Drive | Capacity | Free before cleanup |
|---|---:|---:|
| C: | 350.04 GiB | 13.25 GiB |
| D: | Not mounted / ENOENT | Unavailable |
| E: | 125.32 GiB | 0.703 GiB |

## Inventory

Project-relative paths below start at `E:/Worknai Projects/InquiryExperts`.

| Path / object | Measured size | Purpose | Classification / risk | Estimated recoverable space |
|---|---:|---|---|---:|
| `mobile/frontend/android/app/build` | 3.897 GiB | Generated Android outputs/intermediates | **SAFE candidate**, after approval; rebuilding required. No tracked files returned by git ls-files. Preserve any required distributable/evidence before removal. | Up to 3.897 GiB on E: |
| `mobile/frontend/android/.gradle` | 0.066 GiB | Project Gradle cache | **SAFE candidate**, after approval; regenerate later | Up to 0.066 GiB on E: |
| `website/admin-frontend/dist` | 0.021 GiB | Generated web output | **SAFE candidate**, after approval; no tracked files returned | Up to 0.021 GiB on E: |
| `website/frontend/dist` | 0.068 GiB | Generated web output | **SAFE candidate**, after approval; no tracked files returned | Up to 0.068 GiB on E: |
| Docker build cache | 4.022 GB total; 2.257 GB reported reclaimable | Rebuild acceleration, including shared records | **SAFE candidate** for scoped eligible cache cleanup after approval; rebuild cost, no volume deletion | Docker estimate 2.257 GB internally; host E: recovery unproven |
| Docker images | 7.952 GB total; 2.733 GB reported reclaimable | Required test images plus other projects' images | **REVIEW REQUIRED**; unused does not mean unnecessary. Preserve Step 9/10, Mongo6, Nginx and Redis fixtures | Not approved; image estimates overlap cache/shared layers |
| Ten stopped Docker containers | 213 kB writable layers total | Step 10 fixtures and unrelated projects | **REVIEW REQUIRED**; references/configuration may be required | Negligible; do not remove to chase space |
| Docker volumes: 88 total | 3.486 GB; 2.902 GB reported reclaimable | Database, monitoring and unknown anonymous data | **PROTECTED pending provenance review**; zero links does not prove disposable | 0 approved |
| `E:/DockerData/disk/docker_data.vhdx` | 13.159 GiB logical length | Entire Docker engine disk | **PROTECTED**; never manually delete. Logical size differs from allocated size | No direct deletion; compaction/migration needs separate reviewed procedure |
| `E:/DockerData/main/ext4.vhdx` | 0.094 GiB logical | Docker infrastructure | **PROTECTED** | 0 |
| `E:/Docker` | 3.219 GiB | Installed Docker tooling | **PROTECTED required infrastructure** | 0 |
| `tmp/phase12-mongo` | 0.596 GiB | Retained synthetic pagination fixture | **PROTECTED** for pending verification | 0 |
| `tmp/phase12-step2-mongo` | 1.150 GiB | Retained synthetic large-data fixture | **PROTECTED** for pending verification | 0 |
| `.local-mongo` | 0.228 GiB | Local database files; ownership not fully verified | **PROTECTED**, no database connection made | 0 |
| `tmp` total | 3.658 GiB | Mixed fixtures, credentials, tools and benchmark evidence | **PROTECTED as a whole**; never blanket-delete | 0 approved |
| `tmp/phase12-step4b` | 0.831 GiB | Historical query/performance evidence | **PROTECTED** | 0 |
| `tmp/phase12-step4` | 0.499 GiB | Load tools, fixture metadata and evidence | **PROTECTED** | 0 |
| `tmp/phase12-step5`, `step7`, `step9` | 0.130 / 0.020 / 0.056 GiB | Redis/scaling evidence and private fixture configuration | **PROTECTED** | 0 |
| `tmp/expo-usb` | 0.195 GiB | USB diagnostic artifacts/tools | **REVIEW REQUIRED**; may support current device workflow | 0 approved |
| `tmp/home-redesign`, `tmp/python-runtime` | 0.094 / 0.058 GiB | Prior work and tools | **REVIEW REQUIRED**; not proven unused | 0 approved |
| `artifacts` total | 0.050 GiB | Screenshots and verification artifacts | **PROTECTED**; no duplicates proved by hashes | 0 |
| `.build-tools` | 0.167 GiB | Local tooling | **PROTECTED until dependency ownership verified** | 0 |
| `mobile/frontend/node_modules` | 3.817 GiB | Required mobile dependencies | **PROTECTED** | 0 |
| Backend dependency trees, mobile / website | 0.032 / 0.060 GiB | Required dependencies | **PROTECTED** | 0 |
| Admin / public frontend dependency trees | 0.236 / 0.359 GiB | Required build/test dependencies | **PROTECTED** | 0 |
| `%LOCALAPPDATA%/Temp` | 1.323 GiB apparent | Mixed application temporary files | **REVIEW REQUIRED**; files may be live or contain unsaved work | 0 approved; C: only |
| `%LOCALAPPDATA%/npm-cache` | 10.957 GiB | Download cache, not installed dependencies | **REVIEW REQUIRED**; offline/reinstall utility; C: cleanup does not directly free E: | Up to 10.957 GiB on C: subject to approval and actual allocation |
| `E:/movies` | 32.651 GiB | User-owned media, contents not inspected | **REVIEW REQUIRED**; personal data, no deletion recommendation | Up to selected amount only if user explicitly approves relocation to a suitable external drive |
| `E:/old images` | 1.268 GiB | User-owned files, contents not inspected | **REVIEW REQUIRED**; may be valuable personal data | 0 approved |
| Source, Git/uncommitted work, reports, environment files and credentials | Not cleanup candidates | Required project state | **PROTECTED** | 0 |

The Android directory totals 4.638 GiB; only the two exact generated subdirectories listed above are candidates. The remainder is not approved for deletion. No benchmark files were marked redundant merely because names resemble older runs.

## Concrete approval proposal

**A:** Remove only the four generated build directories listed as SAFE candidates, after confirming their outputs are not required release/evidence artifacts. Upper-bound recovery is **4.052 GiB**, potentially bringing E: to about **4.75 GiB free**. Actual allocation may differ. Preserve Android source, dependencies, environment, reports and all test evidence.

**B:** Optionally remove only eligible unused Docker build cache in a separate approved action, with bounded execution and no images, containers or volumes included. Docker estimates **2.257 GB** internally reclaimable. Do not promise equivalent E: host recovery: the Docker virtual disk may retain its host allocation. No `docker system prune -a --volumes` or blanket volume/image pruning is proposed.

These candidates do **not** establish a safe path to 20–30 GB free. C: currently has only 13.25 GiB free and D: is absent, so moving all Docker/test infrastructure there would not meet that working-space target. Preferred next option: explicitly approved relocation of selected user media (for example, 20–30 GiB from E:/movies) to another sufficiently large external drive, retaining/verifying copies before any source removal. The destination and exact selected files require approval; do not move anything automatically.

Cleanup approval is pending. No new builds, load tests, fixture database startups or repeated successful Step 10 tests were run. The 443-passed/1-skipped and historical 469 counts remain unchanged; their fresh reconciliation and pending integration verification follow disk recovery. Step 10 remains INCOMPLETE. Update its main report with actual before/after measurements and test results only after approved recovery and execution.
