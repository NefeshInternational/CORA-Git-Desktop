/**
 * CORA Git Desktop does not query central.github.com for feature rollouts.
 */
export async function shouldRequestShortLivedTokens(
  _endpoint: string
): Promise<boolean> {
  return false
}
