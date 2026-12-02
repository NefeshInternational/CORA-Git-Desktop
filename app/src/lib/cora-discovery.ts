/**
 * CORA Server auto-detection and persistence for CORA Git Desktop.
 *
 * Discovery order (first match wins):
 * 1. LAN discovery via mDNS/DNS-SD (`_cora-git._tcp`)
 * 2. Email domain (`user@domain` -> `https://git.<domain>/.well-known/cora`)
 * 3. Manual server URL fallback (`<url>/.well-known/cora`)
 */

import {
  ICoraDiscoveryDocument,
  ICoraServerConfig,
  IDiscoveredCoraServer,
} from './cora-types'
import { discoverCoraServers } from '../ui/main-process-proxy'

const SavedCoraServerKey = 'cora-git-desktop:server-config'

export function getCoraGiteaAPIURL(giteaUrl: string): string {
  return `${giteaUrl.replace(/\/+$/, '')}/api/v1`
}

export function isCoraGiteaEndpoint(endpoint: string): boolean {
  return endpoint.replace(/\/+$/, '').endsWith('/api/v1')
}

export function getSavedCoraServer(): ICoraServerConfig | null {
  try {
    const raw = localStorage.getItem(SavedCoraServerKey)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as Partial<ICoraServerConfig>
    if (
      typeof parsed.giteaUrl === 'string' &&
      typeof parsed.oauthClientId === 'string' &&
      parsed.giteaUrl.length > 0 &&
      parsed.oauthClientId.length > 0
    ) {
      return {
        name: parsed.name || 'CORA Server',
        version: parsed.version || '0.0.0',
        giteaUrl: parsed.giteaUrl,
        apiEndpoint: parsed.apiEndpoint || getCoraGiteaAPIURL(parsed.giteaUrl),
        oauthClientId: parsed.oauthClientId,
        oauthRedirectUriPath: parsed.oauthRedirectUriPath || '/callback',
        identityUrl: parsed.identityUrl ?? null,
        updateServerUrl: parsed.updateServerUrl ?? null,
      }
    }
  } catch {
    // ignore corrupt localStorage entry
  }
  return null
}

export function saveCoraServer(config: ICoraServerConfig): void {
  localStorage.setItem(SavedCoraServerKey, JSON.stringify(config))
}

export function clearSavedCoraServer(): void {
  localStorage.removeItem(SavedCoraServerKey)
}

function normalizeServerBaseUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '')
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }
  // Use http:// for local loopback/LAN IP dev servers if no scheme was specified
  if (/^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(trimmed)) {
    return `http://${trimmed}`
  }
  return `https://${trimmed}`
}

/**
 * Fetch and validate `/.well-known/cora` from a CORA Server or CORA Git base URL.
 */
export async function fetchCoraDiscovery(
  baseUrl: string,
  discoveryPath: string = '/.well-known/cora'
): Promise<ICoraServerConfig> {
  const normalizedBase = normalizeServerBaseUrl(baseUrl)
  const path = discoveryPath.startsWith('/') ? discoveryPath : `/${discoveryPath}`
  const url = `${normalizedBase}${path}`

  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(8_000),
  })

  if (!response.ok) {
    throw new Error(
      `Could not reach CORA discovery at ${url} (HTTP ${response.status}).`
    )
  }

  const doc = (await response.json()) as Partial<ICoraDiscoveryDocument>
  const giteaUrl = (doc.gitea_url || normalizedBase).replace(/\/+$/, '')

  if (!doc.oauth_client_id) {
    throw new Error(
      `CORA Server at ${normalizedBase} does not advertise an OAuth client ID. Run scripts/gitea-sso.sh on the server and set GITEA_DESKTOP_CLIENT_ID.`
    )
  }

  return {
    name: doc.name || new URL(giteaUrl).host,
    version: doc.version || '0.0.0',
    giteaUrl,
    apiEndpoint: getCoraGiteaAPIURL(giteaUrl),
    oauthClientId: doc.oauth_client_id,
    oauthRedirectUriPath: doc.oauth_redirect_uri_path || '/callback',
    identityUrl: doc.identity_url ?? null,
    updateServerUrl: doc.update_server_url ?? null,
  }
}

/**
 * Resolve a CORA Server from either a work email (`user@company.com`)
 * or a direct server URL (`https://git.company.com`).
 */
export async function discoverCoraServerByEmailOrUrl(
  emailOrUrl: string
): Promise<ICoraServerConfig> {
  const trimmed = emailOrUrl.trim()
  if (!trimmed) {
    throw new Error('Please enter your work email or CORA Server URL.')
  }

  if (trimmed.includes('@') && !/^https?:\/\//i.test(trimmed)) {
    const domain = trimmed.split('@')[1]?.trim()
    if (!domain) {
      throw new Error('Please enter a valid email address.')
    }

    const candidates = [`https://git.${domain}`, `https://${domain}`]
    let lastError: Error | null = null
    for (const candidate of candidates) {
      try {
        return await fetchCoraDiscovery(candidate)
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err))
      }
    }
    throw (
      lastError ??
      new Error(`No CORA Server found for domain '${domain}'.`)
    )
  }

  return fetchCoraDiscovery(trimmed)
}

/**
 * Discover CORA Servers advertising `_cora-git._tcp` on the local network.
 */
export async function discoverCoraServersOnLan(): Promise<
  ReadonlyArray<IDiscoveredCoraServer>
> {
  try {
    return await discoverCoraServers()
  } catch (err) {
    log.warn('LAN mDNS discovery failed:', err)
    return []
  }
}
