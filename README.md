# CORA Git Desktop

Desktop Git client voor **CORA Git** (Gitea op **CORA Server**), gebaseerd op een fork van [GitHub Desktop](https://github.com/desktop/desktop) (MIT, Electron/TypeScript).

**Eén build voor alle klanten:** er staan geen klant- of serverspecifieke gegevens in de build. De app vindt automatisch een CORA Server op het lokale netwerk (mDNS `_cora-git._tcp`), via e-maildomein (`https://git.<domein>/.well-known/cora`) of via een handmatig ingevulde URL, en logt in via **CORA SSO** (OAuth2 Authorization Code + PKCE).

---

## Belangrijkste functies

- **Automatische serverdetectie**
  1. **LAN-discovery (mDNS/DNS-SD):** luistert naar `_cora-git._tcp.local.` en toont gevonden CORA Servers op het welkomstscherm.
  2. **E-maildomein:** gebruiker vult `naam@bedrijf.nl` in → app controleert `https://git.bedrijf.nl/.well-known/cora` (en fallback `https://bedrijf.nl/.well-known/cora`).
  3. **Handmatige URL:** directe fallback naar een CORA Git-URL.
- **Inloggen via CORA SSO (OAuth2 + PKCE):** RFC 8252 loopback-flow (`http://127.0.0.1:<poort>/callback`) tegen Gitea, dat doorstuurt naar CORA Identity. Het verkregen Gitea-token wordt in de OS-keychain opgeslagen voor zowel API-calls als `git push`/`pull`.
- **Gitea `/api/v1` integratie:** gebruikersinfo, repositories clonen, nieuwe repositories aanmaken/publiceren, organisaties en avatars.
- **Auto-updates via CORA Update Server:** haalt updates op via `/api/v1/desktop-updates/cora-git-desktop/...` (Squirrel.Mac & Squirrel.Windows) in plaats van GitHub.
- **Geen GitHub-telemetrie:** alle calls naar `central.github.com` en `cafe.github.com` zijn verwijderd.

---

## Lokaal ontwikkelen & bouwen

Vereisten: **Node.js 22+** en **npm 11+**.

```bash
npm ci
npm run build:dev
npm start
```

### Productiebuild

```bash
CORA_UPDATE_SERVER_URL=https://updates.cora.nefeshinternational.com \
RELEASE_CHANNEL=production \
npm run build:prod
```

---

## CORA Server voorbereiden

Zorg op de **CORA Server** dat:

1. `./scripts/gitea-sso.sh` (of `./scripts/gitea-sso.sh --desktop-only`) is uitgevoerd om de public OAuth2-applicatie `CORA Git Desktop` in Gitea te registreren.
2. De geprinte `GITEA_DESKTOP_CLIENT_ID` in `apps/backend/.env` staat (samen met `CORA_SERVER_NAME`, `GITEA_URL` en optioneel `CORA_UPDATE_SERVER_URL`).
3. `/.well-known/cora` via nginx op `git.<domein>` wordt doorgestuurd naar de CORA Server backend.

Zie `CORA Server/docs/GITEA.md` en `CORA Server/docs/CORA_GIT_DESKTOP_FORK.md` in `NFI-CORA` voor de volledige server- en distributiedocumentatie.

---

## Upstream-updates bijhouden

```bash
git remote add upstream https://github.com/desktop/desktop.git
git fetch upstream --tags
git merge <release-tag>
```

---

## Licentie

MIT — zie [LICENSE](LICENSE). Gebaseerd op [GitHub Desktop](https://github.com/desktop/desktop) (Copyright © GitHub, Inc.), aangepast voor CORA door Nefesh International BV. GitHub-handelsmerken en -logo's zijn verwijderd en vervangen door CORA-branding.
