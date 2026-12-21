// MASTERCONF: the agent reads the signed-in user's MasterConf organization (events, registrations, calls for papers)
// through the MasterConf MCP server, with the user's own MasterConf (Keycloak) session: no second sign-in.
//
// - At sign-in, the generic OAuth provider holds the Keycloak tokens (holdMasterconfSignIn) until the userinfo answer
//   names the user (keepMasterconfSignIn): the refresh token is kept encrypted in Redis, under the user's Keycloak
//   subject (the Postiz user's providerId), for 30 days.
// - When the agent runs, masterconfMcpTools trades it for a fresh access token (its audience is the MCP server, given by
//   the MCP read scopes of the Keycloak client) and lists the MCP server's tools with it, namespaced `masterconf_*`.
// - The tools are given only in the workspace of the user's own MasterConf organization (Organization.masterconfRef).
// - The same session tells Postiz's auth middleware when Keycloak no longer accepts the user (masterconfSessionState).
// Nothing is configured (MASTERCONF_MCP_URL unset), no session kept, or the MCP server refuses: the agent simply has no
// MasterConf tools. Tokens are never logged.
import { Logger } from '@nestjs/common';
import { MCPClient } from '@mastra/mcp';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const EXPIRY_MARGIN_MS = 30_000;
const logger = new Logger('MasterconfMcp');

const sessionKey = (subject: string) =>
  `masterconf:keycloak-session:${subject}`;

interface AccessToken {
  token: string;
  expiresAt: number;
}

const accessTokens = new Map<string, AccessToken>();
const refreshing = new Map<string, Promise<Refreshed>>();
const clients = new Map<string, { token: string; client: MCPClient }>();

/** The `sub` claim of a JWT, read without checking it (the token comes straight from Keycloak's token endpoint). */
function subjectOf(jwt: string): string | undefined {
  try {
    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1] || '', 'base64url').toString('utf8')
    );
    return typeof payload?.sub === 'string' ? payload.sub : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps the user's Keycloak refresh token after a MasterConf sign-in or a renewal, under `subject` (the user's Keycloak
 * subject, the Postiz user's providerId) or, when not given, the access token's `sub`. Never throws: a failure only means
 * no MasterConf tools and, for the auth middleware, a new sign-in through Keycloak.
 */
export async function saveMasterconfSession(
  accessToken: string,
  refreshToken?: string,
  expiresIn?: number,
  subject = subjectOf(accessToken)
) {
  try {
    if (!subject) {
      return;
    }
    if (expiresIn) {
      accessTokens.set(subject, {
        token: accessToken,
        expiresAt: Date.now() + expiresIn * 1000,
      });
    }
    if (!refreshToken) {
      return;
    }
    await ioRedis.set(
      sessionKey(subject),
      AuthService.fixedEncryption(refreshToken),
      'EX',
      SESSION_TTL_SECONDS
    );
  } catch (err) {
    logger.warn(
      `MasterConf session not kept: ${
        err instanceof Error ? err.name : 'error'
      }`
    );
  }
}

// The tokens of a sign-in, between the token exchange (getToken) and the userinfo answer (getUser), which names the
// subject the session is kept under: the userinfo `sub`, the one the Postiz user is found by.
const signIns = new Map<
  string,
  { refreshToken?: string; expiresIn?: number; at: number }
>();
const SIGN_IN_HOLD_MS = 60_000;

/** Holds a sign-in's tokens until its userinfo answer (keepMasterconfSignIn). Never throws. */
export function holdMasterconfSignIn(
  accessToken: string,
  refreshToken?: string,
  expiresIn?: number
) {
  const now = Date.now();
  for (const [token, held] of signIns) {
    if (now - held.at > SIGN_IN_HOLD_MS) {
      signIns.delete(token);
    }
  }
  signIns.set(accessToken, { refreshToken, expiresIn, at: now });
}

/** Keeps a held sign-in's session under the userinfo subject. Never throws. */
export async function keepMasterconfSignIn(
  accessToken: string,
  subject?: string
) {
  const held = signIns.get(accessToken);
  signIns.delete(accessToken);
  if (!held || !subject) {
    return;
  }
  await saveMasterconfSession(
    accessToken,
    held.refreshToken,
    held.expiresIn,
    subject
  );
}

/** What a refresh learnt: a fresh access token, the session ended (Keycloak refused it, or none is kept), or nothing sure. */
type Refreshed =
  | { state: 'active'; token: string }
  | { state: 'ended' }
  | { state: 'unknown' };

function keycloakConfigured() {
  const {
    POSTIZ_OAUTH_TOKEN_URL,
    POSTIZ_OAUTH_CLIENT_ID,
    POSTIZ_OAUTH_CLIENT_SECRET,
  } = process.env;
  return !!(
    POSTIZ_OAUTH_TOKEN_URL &&
    POSTIZ_OAUTH_CLIENT_ID &&
    POSTIZ_OAUTH_CLIENT_SECRET
  );
}

async function refresh(subject: string): Promise<Refreshed> {
  const {
    POSTIZ_OAUTH_TOKEN_URL,
    POSTIZ_OAUTH_CLIENT_ID,
    POSTIZ_OAUTH_CLIENT_SECRET,
  } = process.env;
  if (
    !POSTIZ_OAUTH_TOKEN_URL ||
    !POSTIZ_OAUTH_CLIENT_ID ||
    !POSTIZ_OAUTH_CLIENT_SECRET
  ) {
    return { state: 'unknown' };
  }
  const stored = await ioRedis.get(sessionKey(subject));
  if (!stored) {
    accessTokens.delete(subject);
    return { state: 'ended' };
  }
  const response = await fetch(POSTIZ_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: POSTIZ_OAUTH_CLIENT_ID,
      client_secret: POSTIZ_OAUTH_CLIENT_SECRET,
      refresh_token: AuthService.fixedDecryption(stored),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const error = await response
      .json()
      .then((answer) => answer?.error)
      .catch(() => undefined);
    if (response.status === 400 && error === 'invalid_grant') {
      // Keycloak refuses this user's session (account disabled or removed, session expired or revoked). Unless another
      // renewal replaced the stored token meanwhile, forget it: the next sign-in keeps a new one.
      if ((await ioRedis.get(sessionKey(subject))) !== stored) {
        return { state: 'unknown' };
      }
      await ioRedis.del(sessionKey(subject));
      accessTokens.delete(subject);
      logger.warn('MasterConf session ended (Keycloak refused its renewal)');
      return { state: 'ended' };
    }
    // Anything else (our client refused, Keycloak failing) says nothing about the user: they stay signed in.
    logger.warn(`MasterConf session refresh failed (HTTP ${response.status})`);
    return { state: 'unknown' };
  }
  const body = await response.json();
  if (typeof body?.access_token !== 'string') {
    return { state: 'unknown' };
  }
  await saveMasterconfSession(
    body.access_token,
    body.refresh_token,
    body.expires_in || 60,
    subject
  );
  return { state: 'active', token: body.access_token };
}

async function currentSession(subject: string): Promise<Refreshed> {
  const cached = accessTokens.get(subject);
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return { state: 'active', token: cached.token };
  }
  const running = refreshing.get(subject);
  if (running) {
    return running;
  }
  const call = refresh(subject)
    .catch((): Refreshed => ({ state: 'unknown' }))
    .finally(() => refreshing.delete(subject));
  refreshing.set(subject, call);
  return call;
}

async function accessTokenFor(subject: string): Promise<string | undefined> {
  const session = await currentSession(subject);
  return session.state === 'active' ? session.token : undefined;
}

/**
 * Whether the user's MasterConf session still holds, for Postiz's own session (auth.middleware.ts): `ended` once Keycloak
 * refused to renew it (account disabled or removed, session revoked) or none is kept, so Postiz signs the user out and
 * the next sign-in goes through Keycloak again; `unknown` when it cannot tell (Keycloak unreachable, not configured), and
 * the user stays signed in. At most one renewal per access token's lifetime (a few minutes). Never throws.
 */
export async function masterconfSessionState(
  subject: string
): Promise<'active' | 'ended' | 'unknown'> {
  if (!subject || !keycloakConfigured()) {
    return 'unknown';
  }
  try {
    return (await currentSession(subject)).state;
  } catch {
    return 'unknown';
  }
}

/** The `organization_ref` claim of a JWT, read without checking it (it comes straight from Keycloak's token endpoint). */
function organizationRefOf(jwt: string): string | undefined {
  try {
    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1] || '', 'base64url').toString('utf8')
    );
    return typeof payload?.organization_ref === 'string'
      ? payload.organization_ref
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The MasterConf MCP server's tools for this user (`masterconf_*`), or none. Only in the workspace of the user's own
 * MasterConf organization (`workspaceRef`, the active Postiz organization's masterconfRef): elsewhere (a workspace the
 * user was invited to) the agent would show one organization's data to the members of another. Never throws.
 */
export async function masterconfMcpTools(
  subject?: string,
  workspaceRef?: string
): Promise<Record<string, any>> {
  const url = process.env.MASTERCONF_MCP_URL;
  if (!url || !subject || !workspaceRef) {
    return {};
  }
  try {
    const token = await accessTokenFor(subject);
    if (!token || organizationRefOf(token) !== workspaceRef) {
      return {};
    }
    let entry = clients.get(subject);
    if (!entry || entry.token !== token) {
      if (entry) {
        entry.client.disconnect().catch(() => undefined);
      }
      entry = {
        token,
        client: new MCPClient({
          id: `masterconf-${subject}-${Date.now()}`,
          servers: {
            masterconf: {
              url: new URL(url),
              requestInit: {
                headers: { Authorization: `Bearer ${token}` },
              },
            },
          },
          timeout: 30_000,
        }),
      };
      clients.set(subject, entry);
    }
    const { tools, errors } = await entry.client.listToolsWithErrors();
    if (errors && Object.keys(errors).length) {
      logger.warn(
        `MasterConf MCP unavailable: ${Object.keys(errors).join(', ')}`
      );
      clients.delete(subject);
      entry.client.disconnect().catch(() => undefined);
    }
    return tools || {};
  } catch (err) {
    logger.warn(
      `MasterConf MCP tools not loaded: ${
        err instanceof Error ? err.name : 'error'
      }`
    );
    return {};
  }
}
