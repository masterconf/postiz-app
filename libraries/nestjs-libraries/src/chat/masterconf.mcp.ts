// MASTERCONF: the agent reads the signed-in user's MasterConf organization (events, registrations, calls for papers)
// through the MasterConf MCP server, with the user's own MasterConf (Keycloak) session: no second sign-in.
//
// - At sign-in, the generic OAuth provider hands the Keycloak refresh token to saveMasterconfSession: it is kept
//   encrypted in Redis, under the user's Keycloak subject (the Postiz user's providerId), for 30 days.
// - When the agent runs, masterconfMcpTools trades it for a fresh access token (its audience is the MCP server, given by
//   the MCP read scopes of the Keycloak client) and lists the MCP server's tools with it, namespaced `masterconf_*`.
// Nothing is configured (MASTERCONF_MCP_URL unset), no session kept, or the MCP server refuses: the agent simply has no
// MasterConf tools. Tokens are never logged.
import { Logger } from '@nestjs/common';
import { MCPClient } from '@mastra/mcp';
import { ioRedis } from '@gitroom/nestjs-libraries/redis/redis.service';
import { AuthService } from '@gitroom/helpers/auth/auth.service';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30;
const EXPIRY_MARGIN_MS = 30_000;
const logger = new Logger('MasterconfMcp');

const sessionKey = (subject: string) => `masterconf:keycloak-session:${subject}`;

interface AccessToken {
  token: string;
  expiresAt: number;
}

const accessTokens = new Map<string, AccessToken>();
const refreshing = new Map<string, Promise<string | undefined>>();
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

/** Keeps the user's Keycloak refresh token after a MasterConf sign-in. Never throws: a failure only means no MasterConf tools. */
export async function saveMasterconfSession(
  accessToken: string,
  refreshToken?: string,
  expiresIn?: number
) {
  try {
    const subject = subjectOf(accessToken);
    if (!subject || !refreshToken) {
      return;
    }
    await ioRedis.set(
      sessionKey(subject),
      AuthService.fixedEncryption(refreshToken),
      'EX',
      SESSION_TTL_SECONDS
    );
    if (expiresIn) {
      accessTokens.set(subject, {
        token: accessToken,
        expiresAt: Date.now() + expiresIn * 1000,
      });
    }
  } catch (err) {
    logger.warn(
      `MasterConf session not kept: ${err instanceof Error ? err.name : 'error'}`
    );
  }
}

async function refresh(subject: string): Promise<string | undefined> {
  const { POSTIZ_OAUTH_TOKEN_URL, POSTIZ_OAUTH_CLIENT_ID, POSTIZ_OAUTH_CLIENT_SECRET } =
    process.env;
  if (!POSTIZ_OAUTH_TOKEN_URL || !POSTIZ_OAUTH_CLIENT_ID || !POSTIZ_OAUTH_CLIENT_SECRET) {
    return undefined;
  }
  const stored = await ioRedis.get(sessionKey(subject));
  if (!stored) {
    return undefined;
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
    if (response.status === 400 || response.status === 401) {
      // The session ended (signed out, expired, revoked): forget it, the next sign-in keeps a new one.
      await ioRedis.del(sessionKey(subject));
      accessTokens.delete(subject);
    }
    logger.warn(`MasterConf session refresh refused (HTTP ${response.status})`);
    return undefined;
  }
  const body = await response.json();
  if (typeof body?.access_token !== 'string') {
    return undefined;
  }
  await saveMasterconfSession(
    body.access_token,
    body.refresh_token,
    body.expires_in || 60
  );
  return body.access_token;
}

async function accessTokenFor(subject: string): Promise<string | undefined> {
  const cached = accessTokens.get(subject);
  if (cached && cached.expiresAt - EXPIRY_MARGIN_MS > Date.now()) {
    return cached.token;
  }
  const running = refreshing.get(subject);
  if (running) {
    return running;
  }
  const call = refresh(subject).finally(() => refreshing.delete(subject));
  refreshing.set(subject, call);
  return call;
}

/** The MasterConf MCP server's tools for this user (`masterconf_*`), or none. Never throws. */
export async function masterconfMcpTools(
  subject?: string
): Promise<Record<string, any>> {
  const url = process.env.MASTERCONF_MCP_URL;
  if (!url || !subject) {
    return {};
  }
  try {
    const token = await accessTokenFor(subject);
    if (!token) {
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
      logger.warn(`MasterConf MCP unavailable: ${Object.keys(errors).join(', ')}`);
      clients.delete(subject);
      entry.client.disconnect().catch(() => undefined);
    }
    return tools || {};
  } catch (err) {
    logger.warn(
      `MasterConf MCP tools not loaded: ${err instanceof Error ? err.name : 'error'}`
    );
    return {};
  }
}
