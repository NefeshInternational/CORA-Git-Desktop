<div align="center">

<img src="app/static/linux/icon-logo.png" alt="CORA Git Desktop" width="128" height="128" />

# CORA Git Desktop

**A cross-platform Git desktop client for CORA Git (Gitea on CORA Server) with zero-config LAN auto-discovery, CORA SSO, and private auto-updates.**

[![License: MIT](https://img.shields.io/badge/License-MIT-38bdf8.svg)](LICENSE)
[![Build Status](https://github.com/NefeshInternational/CORA-Git-Desktop/actions/workflows/build-cora.yml/badge.svg)](https://github.com/NefeshInternational/CORA-Git-Desktop/actions/workflows/build-cora.yml)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-0f172a.svg)](#building-from-source)
[![Built on Electron & TypeScript](https://img.shields.io/badge/Stack-Electron%20%2B%20TypeScript-0ea5e9.svg)](#project-structure)

</div>

---

## Overview

**CORA Git Desktop** is a desktop Git client for organizations running **CORA Server** with **CORA Git** (self-hosted Gitea + CORA Identity SSO). Based on a fork of [GitHub Desktop](https://github.com/desktop/desktop), it brings one-click cloning, committing, branching, diffing, pushing, and pulling to self-hosted CORA environments without relying on GitHub cloud services.

### One Build for All Customers

There are **no per-customer builds**. Every customer downloads the exact same installer. Server URLs, OAuth2 client IDs, and update server locations are never hardcoded into the binary—they are discovered dynamically at runtime from the customer's CORA Server.

---

## Features

| Capability | Details |
| --- | --- |
| **LAN Auto-Discovery (mDNS)** | Automatically browses `_cora-git._tcp.local.` on the local network and lists available CORA Servers on the welcome screen for one-click sign-in. |
| **Email-Domain Discovery** | Entering `you@company.com` probes `https://git.company.com/.well-known/cora` (falling back to `https://company.com/.well-known/cora`) automatically. |
| **Manual URL Fallback** | Supports connecting directly to any CORA Git URL (including `http://` LAN/dev addresses) and remembers the chosen server across restarts. |
| **CORA SSO (OAuth2 + PKCE)** | Authenticates via RFC 8252 loopback OAuth2 Authorization Code + PKCE (`S256`) against Gitea, which delegates login to CORA Identity. Credentials are stored in the OS keychain for both API calls and Git HTTPS push/pull. |
| **Gitea `/api/v1` Integration** | Native support for Gitea user profiles, emails, organizations, repository listing (clone dialog), repository creation/publishing, and avatars. |
| **CORA Update Server** | Auto-updates via CORA Update Server (`/api/v1/desktop-updates/cora-git-desktop/...`) using Squirrel.Mac and Squirrel.Windows feeds with Ed25519 signature verification. |
| **Zero GitHub Telemetry** | All requests to `central.github.com` and `cafe.github.com` are removed. No usage metrics or crash telemetry are sent to third parties. |

---

## How Discovery & SSO Work

```mermaid
sequenceDiagram
    participant App as CORA Git Desktop
    participant Server as CORA Server (nginx + backend)
    participant Gitea as CORA Git (Gitea 1.26+)
    participant IdP as CORA Identity (OIDC)

    App->>Server: 1. mDNS (_cora-git._tcp) or GET /.well-known/cora
    Server-->>App: { name, gitea_url, oauth_client_id, update_server_url }

    App->>App: 2. Start loopback listener on http://127.0.0.1:<port>/callback + PKCE (S256)
    App->>Gitea: 3. Open browser -> /login/oauth/authorize (public client + code_challenge)
    Gitea->>IdP: 4. Redirect user to "Sign in with CORA"
    IdP-->>Gitea: 5. OIDC authentication succeeds
    Gitea-->>App: 6. Redirect to http://127.0.0.1:<port>/callback?code=...&state=...

    App->>Gitea: 7. POST /login/oauth/access_token (code + code_verifier, no client_secret)
    Gitea-->>App: 8. Gitea access_token (stored in OS keychain)
    App->>Gitea: 9. API (/api/v1/*) & Git push/pull over HTTPS
```

### Why Authenticate Through Gitea Instead of CORA Identity Directly?

Git `push` and `pull` operations talk to **Gitea**, and Gitea only accepts its own OAuth2/access tokens—not raw CORA Identity tokens. By running OAuth2 + PKCE against Gitea while Gitea delegates login to CORA Identity, users sign in with their standard CORA account and the desktop app receives a native Gitea token that works for both the Gitea API and Git over HTTPS.

---

## Server Prerequisites (CORA Server)

CORA Git Desktop pairs with **CORA Server** (with CORA Git enabled):

1. **Register the CORA Git Desktop OAuth2 public client in Gitea:**

   ```bash
   # On the CORA Server host (add COMPOSE_FILE=docker-compose.prod.yml in production)
   ./scripts/gitea-sso.sh
   # Or to only register/print the desktop client ID without touching OIDC settings:
   ./scripts/gitea-sso.sh --desktop-only
   ```

   This idempotently registers an instance-wide (`uid = 0`) public OAuth2 application (`confidential_client = false`, `skip_secondary_authorization = true`) with RFC 8252 loopback redirect URIs (`http://127.0.0.1/callback`, `http://[::1]/callback`, `http://127.0.0.1`).

2. **Configure `apps/backend/.env` on CORA Server:**

   ```env
   CORA_SERVER_NAME=Acme CORA
   GITEA_URL=https://git.acme.example
   GITEA_DESKTOP_CLIENT_ID=<uuid-printed-by-gitea-sso.sh>
   CORA_UPDATE_SERVER_URL=https://updates.acme.example
   MDNS_ENABLED=true
   ```

3. **Proxy `/.well-known/cora` in nginx** on `git.<domain>` to the CORA Server backend (see `CORA Server/nginx.conf.example` in `NFI-CORA`).

### Expected `/.well-known/cora` Response

```json
{
  "name": "Acme CORA",
  "version": "0.1.0",
  "gitea_url": "https://git.acme.example",
  "oauth_client_id": "11111111-2222-3333-4444-555555555555",
  "oauth_redirect_uri_path": "/callback",
  "oauth_pkce_required": true,
  "identity_url": "https://id.acme.example",
  "update_server_url": "https://updates.acme.example"
}
```

---

## Building from Source

### Prerequisites

- **Node.js** `>= 22.12.0`
- **npm** `>= 11.17.0`
- Platform build tools for native Electron modules (`keytar`, `dugite`):
  - **macOS:** Xcode Command Line Tools
  - **Windows:** Visual Studio Build Tools (C++ workload) + Python 3
  - **Linux:** `build-essential`, `libsecret-1-dev`, `libxkbfile-dev`

### Local Development

```bash
git clone https://github.com/NefeshInternational/CORA-Git-Desktop.git
cd CORA-Git-Desktop
npm ci
npm run build:dev
npm start
```

### Production Build & Packaging

```bash
CORA_UPDATE_SERVER_URL=https://updates.cora.nefeshinternational.com \
RELEASE_CHANNEL=production \
npm run build:prod
```

Multi-platform CI builds (macOS `arm64`, Windows `x64`, Linux `x64`) are defined in [`.github/workflows/build-cora.yml`](.github/workflows/build-cora.yml).

### Build Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `RELEASE_CHANNEL` | `development` | Release channel (`development`, `beta`, `production` → maps to `stable` on CORA Update Server). |
| `CORA_UPDATE_SERVER_URL` | `https://updates.cora.nefeshinternational.com` | Fallback CORA Update Server URL (overridden at runtime if `/.well-known/cora` provides `update_server_url`). |
| `npm_config_arch` | Host arch | Target CPU architecture (`x64` or `arm64`). |

---

## Auto-Updates (CORA Update Server)

CORA Git Desktop uses **CORA Update Server**'s public desktop feed (product slug `cora-git-desktop`, seeded with `is_public = true`):

| Platform | Feed Endpoint |
| --- | --- |
| **macOS (Squirrel.Mac)** | `GET /api/v1/desktop-updates/cora-git-desktop/darwin-<arch>/<channel>/<current_version>` |
| **Windows (Squirrel.Windows)** | `GET /api/v1/desktop-updates/cora-git-desktop/win32-<arch>/<channel>/RELEASES` |
| **Artifact Download** | `GET /api/v1/desktop-updates/download/<artifact_id>` (includes `x-SHA256` and `x-Ed25519-Signature` headers) |
| **Public Signing Key** | `GET /api/v1/desktop-updates/public-key` (Ed25519 PEM) |

---

## Project Structure (CORA Additions)

```text
├── .github/workflows/build-cora.yml          # Multi-platform CI build workflow
├── app/
│   ├── package.json                          # CORA Git Desktop app metadata & bundle ID
│   ├── src/
│   │   ├── lib/
│   │   │   ├── api.ts                        # Gitea /api/v1 API adaptations
│   │   │   ├── cora-discovery.ts             # /.well-known/cora & email-domain discovery
│   │   │   ├── cora-types.ts                 # Shared CORA discovery & OAuth2 types
│   │   │   ├── ipc-shared.ts                 # Typed IPC channels (mDNS + loopback OAuth)
│   │   │   └── stores/sign-in-store.ts       # CORA discovery + PKCE sign-in flow
│   │   ├── main-process/
│   │   │   ├── cora-mdns-discovery.ts        # Zero-dependency mDNS browser (_cora-git._tcp)
│   │   │   ├── cora-oauth.ts                 # RFC 8252 loopback OAuth2 + PKCE handler
│   │   │   └── main.ts                       # Protocol handler (cora-git-desktop://) & IPC
│   │   └── ui/
│   │       ├── lib/update-store.ts           # CORA Update Server feed resolver
│   │       ├── sign-in/sign-in.tsx           # CORA Server sign-in dialog
│   │       └── welcome/start.tsx             # Welcome screen with automatic LAN discovery
│   └── static/logos/                         # CORA Git Desktop icons (ICO, ICNS, PNG, GIF, SVG)
└── script/
    ├── build.ts                              # Packaging & URL scheme configuration
    └── dist-info.ts                          # Executable names & CORA Update Server URLs
```

---

## Keeping Up with Upstream

This repository is maintained as a clean fork of [`desktop/desktop`](https://github.com/desktop/desktop) so upstream GitHub Desktop releases can be merged in periodically:

```bash
git remote add upstream https://github.com/desktop/desktop.git
git fetch upstream --tags
git merge <upstream-release-tag>
```

---

## Troubleshooting

- **Server not found on LAN (mDNS):** On Linux hosts running CORA Server in Docker bridge mode, UDP multicast (`5353`) does not cross the bridge to the LAN. Either configure `MDNS_ADVERTISE_HOST=<lan-ip>` with host networking, publish a static Avahi service on the Docker host, or connect via email/URL once (the app remembers the server afterwards).
- **OAuth redirect URI mismatch:** Gitea 1.26+ supports RFC 8252 dynamic loopback ports **only** for IP literals (`127.0.0.1` and `[::1]`), not `localhost`. Ensure `scripts/gitea-sso.sh` registered `http://127.0.0.1/callback` with `confidential_client = FALSE`.
- **Missing `oauth_client_id` error during discovery:** Run `./scripts/gitea-sso.sh --desktop-only` on CORA Server, add the printed `GITEA_DESKTOP_CLIENT_ID` to `apps/backend/.env`, and restart the backend container.

---

## License & Attribution

Licensed under the **MIT License** — see [LICENSE](LICENSE).

- Original software: [GitHub Desktop](https://github.com/desktop/desktop) — Copyright © GitHub, Inc.
- CORA Git Desktop modifications: Copyright © Nefesh International BV.
- All GitHub trademarks, names, and logos have been removed and replaced with CORA branding in accordance with GitHub's trademark guidelines.
