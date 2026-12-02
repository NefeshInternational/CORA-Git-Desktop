import * as crypto from 'crypto'
import * as http from 'http'
import { AddressInfo } from 'net'
import { shell } from 'electron'
import { ICoraOAuthRequest, ICoraOAuthTokenResult } from '../lib/cora-types'

const OAUTH_TIMEOUT_MS = 5 * 60 * 1000

function base64UrlEncode(buf: Buffer): string {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = base64UrlEncode(crypto.randomBytes(48))
  const challenge = base64UrlEncode(
    crypto.createHash('sha256').update(verifier).digest()
  )
  return { verifier, challenge }
}

const SUCCESS_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>CORA Git Desktop</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0;
         display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 32px;
          max-width: 420px; text-align: center; }
  h1 { margin: 0 0 12px; font-size: 20px; color: #38bdf8; }
  p { margin: 0; color: #cbd5e1; line-height: 1.5; }
</style></head>
<body><div class="card">
  <h1>Signed in to CORA Git Desktop</h1>
  <p>Authentication succeeded. You can close this tab and return to CORA Git Desktop.</p>
</div></body></html>`

const ERROR_HTML = (msg: string) => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>CORA Git Desktop — Sign-in Error</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #e2e8f0;
         display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
  .card { background: #1e293b; border: 1px solid #7f1d1d; border-radius: 12px; padding: 32px;
          max-width: 420px; text-align: center; }
  h1 { margin: 0 0 12px; font-size: 20px; color: #f87171; }
  p { margin: 0; color: #cbd5e1; line-height: 1.5; }
</style></head>
<body><div class="card">
  <h1>Sign-in failed</h1>
  <p>${msg.replace(/[<>&"]/g, '')}</p>
</div></body></html>`

/**
 * Perform OAuth2 Authorization Code + PKCE (RFC 8252) sign-in against Gitea.
 *
 * Uses `http://127.0.0.1:<ephemeral-port>/callback` because Gitea 1.26+ matches
 * dynamic loopback ports strictly on IP literals (`127.0.0.1` / `[::1]`).
 */
export async function performCoraOAuthSignIn(
  req: ICoraOAuthRequest
): Promise<ICoraOAuthTokenResult> {
  const giteaBase = req.giteaUrl.replace(/\/+$/, '')
  const callbackPath = req.redirectUriPath || '/callback'
  const { verifier, challenge } = generatePkcePair()
  const state = base64UrlEncode(crypto.randomBytes(24))

  const { code, redirectUri } = await new Promise<{
    code: string
    redirectUri: string
  }>((resolve, reject) => {
    let settled = false
    let server: http.Server | null = null

    const cleanup = () => {
      clearTimeout(timeout)
      if (server) {
        server.close()
        server = null
      }
    }

    const fail = (err: Error) => {
      if (settled) {
        return
      }
      settled = true
      cleanup()
      reject(err)
    }

    const timeout = setTimeout(() => {
      fail(new Error('Sign-in timed out. Please try again.'))
    }, OAUTH_TIMEOUT_MS)

    server = http.createServer((incoming, res) => {
      const reqUrl = new URL(incoming.url || '/', 'http://127.0.0.1')
      if (reqUrl.pathname !== callbackPath) {
        res.writeHead(404)
        res.end('Not found')
        return
      }

      const error = reqUrl.searchParams.get('error')
      const errorDesc = reqUrl.searchParams.get('error_description')
      const returnedState = reqUrl.searchParams.get('state')
      const authCode = reqUrl.searchParams.get('code')

      if (error) {
        const msg = errorDesc || error
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(ERROR_HTML(msg))
        fail(new Error(`CORA SSO error: ${msg}`))
        return
      }

      if (!authCode || returnedState !== state) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(ERROR_HTML('Invalid OAuth state or missing authorization code.'))
        fail(new Error('Invalid OAuth state or missing authorization code.'))
        return
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(SUCCESS_HTML)

      if (!settled) {
        settled = true
        const addr = server?.address() as AddressInfo | null
        const boundPort = addr?.port ?? 0
        const usedRedirectUri = `http://127.0.0.1:${boundPort}${callbackPath}`
        cleanup()
        resolve({ code: authCode, redirectUri: usedRedirectUri })
      }
    })

    server.on('error', err => fail(err))

    server.listen(0, '127.0.0.1', () => {
      const addr = server?.address() as AddressInfo | null
      if (!addr) {
        fail(new Error('Failed to bind local OAuth callback server.'))
        return
      }

      const redirectUriLocal = `http://127.0.0.1:${addr.port}${callbackPath}`
      const authorizeUrl = new URL(`${giteaBase}/login/oauth/authorize`)
      authorizeUrl.searchParams.set('client_id', req.clientId)
      authorizeUrl.searchParams.set('redirect_uri', redirectUriLocal)
      authorizeUrl.searchParams.set('response_type', 'code')
      authorizeUrl.searchParams.set('code_challenge', challenge)
      authorizeUrl.searchParams.set('code_challenge_method', 'S256')
      authorizeUrl.searchParams.set('state', state)

      shell.openExternal(authorizeUrl.toString()).catch(err => fail(err))
    })
  })

  // Exchange authorization code + PKCE verifier for a Gitea access token (public client)
  const tokenUrl = `${giteaBase}/login/oauth/access_token`
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: req.clientId,
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  })

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  })

  if (!response.ok) {
    const text = await response.text()
    throw new Error(
      `Failed to exchange OAuth code with CORA Git (${response.status}): ${text}`
    )
  }

  const tokenData = (await response.json()) as {
    access_token?: string
    refresh_token?: string
    token_type?: string
    expires_in?: number
    error?: string
    error_description?: string
  }

  if (!tokenData.access_token) {
    throw new Error(
      tokenData.error_description ||
        tokenData.error ||
        'CORA Git did not return an access token.'
    )
  }

  return {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    tokenType: tokenData.token_type || 'bearer',
    expiresIn: tokenData.expires_in,
  }
}
