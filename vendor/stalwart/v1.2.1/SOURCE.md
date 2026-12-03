# Stalwart v1.2.1: source record

The engine Compact runs, unmodified. This file records where the exact source is. The tarball itself is not in git (7 MB);
it is attached to a draft GitHub Release of this repository, named `engine-stalwart-v1.2.1`.

| | |
|---|---|
| Upstream project | https://github.com/stalwartlabs/stalwart |
| Release | https://github.com/stalwartlabs/stalwart/releases/tag/v1.2.1 (published 2026-11-26) |
| Commit | `0b1342eda2eb8a211f44e1d6308cbf9d7ed61aeb` (also the `org.opencontainers.image.revision` label of the image) |
| Source tarball | https://github.com/stalwartlabs/stalwart/archive/refs/tags/v1.2.1.tar.gz |
| Tarball sha256 | `9597f6d746718b4277c1cd13bfac6218979c1eccaa10d88ac00534e1689a9433` |
| Our copy | draft release `engine-stalwart-v1.2.1` in DEVSPARK-GLOBAL/flarre (assets: `stalwart-v1.2.1-source.tar.gz`, licence texts, `SHA256SUMS.txt`); see https://github.com/DEVSPARK-GLOBAL/flarre/releases |
| Image (upstream) | `stalwartlabs/stalwart@sha256:ed3153af935f0125ed0424b2a6d7d5891915a9249189dda76860a27f906b64ea` (multi-arch index) |
| Image (our mirror) | `ghcr.io/devspark-global/fllare-mail-engine@sha256:ed3153af935f0125ed0424b2a6d7d5891915a9249189dda76860a27f906b64ea` (same digest, private package) |

## Licences in the tarball (`LICENSES/`)

The project is dual-licensed: AGPL-3.0 and the proprietary Stalwart Enterprise License v2 (SELv2).
Compact uses the AGPL-3.0 grant, unmodified, with no Enterprise key.

| File | sha256 |
|---|---|
| `LICENSES/AGPL-3.0-only.txt` (GNU Affero General Public License v3.0) | `d8a6cc31abc16b6748c7a21f21611f5a1ec33f67d22ca23d7da1c19b95496bee` |
| `LICENSES/LicenseRef-SEL.txt` (Stalwart Enterprise License 2.0, last update 29 March 2026) | `4ba82ae0a9465f919bc59c1f2e0ab6190ad81fd020101c6089c79a6dde5e38b3` |
| `LICENSES/Apache-2.0.txt` (third-party files) | `a60eea817514531668d7e00765731449fe14d059d3249e0bc93b36de45f759f2` |
| `LICENSES/MIT.txt` (third-party files) | `23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3` |
| `LICENSES/Unlicense.txt` (third-party files) | `7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c` |

## Verify a download

```bash
curl -sSL -o stalwart-v1.2.1.tar.gz https://github.com/stalwartlabs/stalwart/archive/refs/tags/v1.2.1.tar.gz
shasum -a 256 stalwart-v1.2.1.tar.gz     # must print the tarball sha256 above
```
