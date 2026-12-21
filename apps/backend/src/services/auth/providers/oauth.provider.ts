import {
  AuthProvider,
  AuthProviderAbstract,
} from '@gitroom/backend/services/auth/providers.interface';
import {
  holdMasterconfSignIn,
  keepMasterconfSignIn,
} from '@gitroom/nestjs-libraries/chat/masterconf.mcp'; // MASTERCONF

@AuthProvider({ provider: 'GENERIC' })
export class OauthProvider extends AuthProviderAbstract {
  private getConfig() {
    const {
      POSTIZ_OAUTH_AUTH_URL,
      POSTIZ_OAUTH_CLIENT_ID,
      POSTIZ_OAUTH_CLIENT_SECRET,
      POSTIZ_OAUTH_TOKEN_URL,
      POSTIZ_OAUTH_USERINFO_URL,
      FRONTEND_URL,
    } = process.env;

    if (
      !POSTIZ_OAUTH_USERINFO_URL ||
      !POSTIZ_OAUTH_TOKEN_URL ||
      !POSTIZ_OAUTH_CLIENT_ID ||
      !POSTIZ_OAUTH_CLIENT_SECRET ||
      !POSTIZ_OAUTH_AUTH_URL ||
      !FRONTEND_URL
    ) {
      throw new Error('POSTIZ_OAUTH environment variables are not set');
    }

    return {
      authUrl: POSTIZ_OAUTH_AUTH_URL,
      clientId: POSTIZ_OAUTH_CLIENT_ID,
      clientSecret: POSTIZ_OAUTH_CLIENT_SECRET,
      tokenUrl: POSTIZ_OAUTH_TOKEN_URL,
      userInfoUrl: POSTIZ_OAUTH_USERINFO_URL,
      frontendUrl: FRONTEND_URL,
    };
  }

  generateLink(query?: { state?: string }): string {
    const { authUrl, clientId, frontendUrl } = this.getConfig();
    const params = new URLSearchParams({
      client_id: clientId,
      // MASTERCONF: POSTIZ_OAUTH_SCOPE (compose.marketing.yml) adds offline_access and the MasterConf MCP read scopes,
      // so the agent can read the user's organization through the MCP server (chat/masterconf.mcp.ts).
      scope: process.env.POSTIZ_OAUTH_SCOPE || 'openid profile email',
      response_type: 'code',
      state: query?.state || 'login',
      redirect_uri: `${frontendUrl}/settings`,
    });

    return `${authUrl}?${params.toString()}`;
  }

  async getToken(code: string, _redirectUri?: string): Promise<string> {
    const { tokenUrl, clientId, clientSecret, frontendUrl } = this.getConfig();
    const response = await fetch(`${tokenUrl}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: `${frontendUrl}/settings`,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Token request failed: ${error}`);
    }

    const { access_token, refresh_token, expires_in } = await response.json();
    // MASTERCONF: keep the MasterConf session (the agent's MasterConf tools, Postiz's own session), once getUser names the user.
    holdMasterconfSignIn(access_token, refresh_token, expires_in);
    return access_token;
  }

  async getUser(access_token: string): Promise<{
    email: string;
    id: string;
    company?: string;
    organizationRef?: string;
  }> {
    const { userInfoUrl } = this.getConfig();
    const response = await fetch(`${userInfoUrl}`, {
      headers: {
        Authorization: `Bearer ${access_token}`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`User info request failed: ${error}`);
    }

    // MASTERCONF: the company of a new account is the user's MasterConf organization (Keycloak claims), never typed.
    const {
      email,
      sub: id,
      organization_name,
      organization_ref,
    } = await response.json();
    const company = [organization_name, organization_ref]
      .map((value) => (typeof value === 'string' ? value.trim() : ''))
      .find((value) => value.length > 0);
    // MASTERCONF: the MasterConf organization whose shared workspace the user joins (auth.service.ts).
    const organizationRef =
      typeof organization_ref === 'string' && organization_ref.trim()
        ? organization_ref.trim()
        : undefined;
    // MASTERCONF: the session is kept under the userinfo subject, the one the Postiz user is found by (never throws).
    await keepMasterconfSignIn(access_token, id);
    return { email, id, company, organizationRef };
  }
}
