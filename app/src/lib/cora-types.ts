/**
 * Shared types for CORA Server discovery (`/.well-known/cora`, mDNS `_cora-git._tcp`)
 * and Gitea OAuth2 + PKCE authentication.
 */

export interface ICoraDiscoveryDocument {
  readonly name: string
  readonly version: string
  readonly gitea_url: string | null
  readonly oauth_client_id: string | null
  readonly oauth_redirect_uri_path?: string
  readonly oauth_pkce_required?: boolean
  readonly identity_url?: string | null
  readonly update_server_url?: string | null
}

export interface IDiscoveredCoraServer {
  readonly name: string
  readonly host: string
  readonly port: number
  readonly giteaUrl: string | null
  readonly discoveryPath: string
  readonly version?: string
  readonly oauthClientId?: string
}

export interface ICoraServerConfig {
  readonly name: string
  readonly version: string
  readonly giteaUrl: string
  readonly apiEndpoint: string
  readonly oauthClientId: string
  readonly oauthRedirectUriPath: string
  readonly identityUrl: string | null
  readonly updateServerUrl: string | null
}

export interface ICoraOAuthRequest {
  readonly giteaUrl: string
  readonly clientId: string
  readonly redirectUriPath?: string
}

export interface ICoraOAuthTokenResult {
  readonly accessToken: string
  readonly refreshToken?: string
  readonly tokenType: string
  readonly expiresIn?: number
}
