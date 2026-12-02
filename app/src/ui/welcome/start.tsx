import * as React from 'react'
import { WelcomeStep } from './welcome'
import { LinkButton } from '../lib/link-button'
import { Dispatcher } from '../dispatcher'
import { Octicon } from '../octicons'
import * as octicons from '../octicons/octicons.generated'
import { Button } from '../lib/button'
import { Loading } from '../lib/loading'
import { BrowserRedirectMessage } from '../lib/authentication-form'
import {
  discoverCoraServersOnLan,
  getSavedCoraServer,
} from '../../lib/cora-discovery'
import { IDiscoveredCoraServer } from '../../lib/cora-types'

export const CreateAccountURL = ''

interface IStartProps {
  readonly advance: (step: WelcomeStep) => void
  readonly dispatcher: Dispatcher
  readonly loadingBrowserAuth: boolean
}

interface IStartState {
  readonly scanningLan: boolean
  readonly discoveredServers: ReadonlyArray<IDiscoveredCoraServer>
  readonly discoveryError: string | null
}

/** The first step of the CORA Git Desktop Welcome flow. */
export class Start extends React.Component<IStartProps, IStartState> {
  private isMountedFlag = false

  public constructor(props: IStartProps) {
    super(props)
    const saved = getSavedCoraServer()
    this.state = {
      scanningLan: true,
      discoveredServers: saved
        ? [
            {
              name: saved.name,
              host: new URL(saved.giteaUrl).hostname,
              port: Number(new URL(saved.giteaUrl).port) || 443,
              giteaUrl: saved.giteaUrl,
              discoveryPath: '/.well-known/cora',
              version: saved.version,
              oauthClientId: saved.oauthClientId,
            },
          ]
        : [],
      discoveryError: null,
    }
  }

  public componentDidMount() {
    this.isMountedFlag = true
    void this.scanForServers()
  }

  public componentWillUnmount() {
    this.isMountedFlag = false
  }

  private scanForServers = async () => {
    this.setState({ scanningLan: true, discoveryError: null })
    const lanServers = await discoverCoraServersOnLan()
    if (!this.isMountedFlag) {
      return
    }

    const byUrl = new Map<string, IDiscoveredCoraServer>()
    for (const s of this.state.discoveredServers) {
      if (s.giteaUrl) {
        byUrl.set(s.giteaUrl, s)
      }
    }
    for (const s of lanServers) {
      if (s.giteaUrl) {
        byUrl.set(s.giteaUrl, s)
      }
    }

    this.setState({
      scanningLan: false,
      discoveredServers: Array.from(byUrl.values()),
    })
  }

  public render() {
    const { discoveredServers, scanningLan, discoveryError } = this.state

    return (
      <section
        id="start"
        aria-label="Welcome to CORA Git Desktop"
        aria-describedby="start-description"
      >
        <div className="start-content">
          <h1 className="welcome-title">
            Welcome to <span>CORA Git Desktop</span>
          </h1>
          {!this.props.loadingBrowserAuth ? (
            <p id="start-description" className="welcome-text">
              Connect to your organization&apos;s CORA Server and sign in with
              CORA SSO to clone, commit, push, and pull repositories.
            </p>
          ) : (
            <p>{BrowserRedirectMessage}</p>
          )}

          {scanningLan && discoveredServers.length === 0 && (
            <p className="welcome-text">
              <Loading /> Searching your local network for a CORA Server…
            </p>
          )}

          {discoveryError && <p className="welcome-text">{discoveryError}</p>}

          <div className="welcome-main-buttons">
            {discoveredServers.map(server => (
              <Button
                key={server.giteaUrl || server.name}
                type="submit"
                className="button-with-icon"
                disabled={this.props.loadingBrowserAuth}
                onClick={() => this.connectToDiscoveredServer(server)}
              >
                {this.props.loadingBrowserAuth && <Loading />}
                Sign in to {server.name}
                <Octicon symbol={octicons.linkExternal} />
              </Button>
            ))}

            {this.props.loadingBrowserAuth ? (
              <Button onClick={this.cancelBrowserAuth}>Cancel</Button>
            ) : (
              <Button
                type={discoveredServers.length === 0 ? 'submit' : 'button'}
                onClick={this.signInWithEmailOrUrl}
                autoFocus={discoveredServers.length === 0}
              >
                Connect with email or server URL
              </Button>
            )}
          </div>

          <div className="skip-action-container">
            <LinkButton className="skip-button" onClick={this.skip}>
              Skip this step
            </LinkButton>
          </div>
        </div>

        <div className="start-footer">
          <p>
            CORA Git Desktop does not send telemetry or usage metrics to third
            parties.
          </p>
        </div>
      </section>
    )
  }

  private connectToDiscoveredServer = async (server: IDiscoveredCoraServer) => {
    const target = server.giteaUrl || `http://${server.host}:${server.port}`
    this.props.advance(WelcomeStep.SignInToEnterprise)
    this.props.dispatcher.beginEnterpriseSignIn()
    await this.props.dispatcher.setSignInEndpoint(target)
  }

  private cancelBrowserAuth = () => {
    this.props.advance(WelcomeStep.Start)
  }

  private signInWithEmailOrUrl = () => {
    this.props.advance(WelcomeStep.SignInToEnterprise)
  }

  private skip = () => {
    this.props.advance(WelcomeStep.ConfigureGit)
  }
}
