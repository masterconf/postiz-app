export const dynamic = 'force-dynamic';
import { Login } from '@gitroom/frontend/components/auth/login';
import { OidcRedirect } from '@gitroom/frontend/components/auth/oidc.redirect';
import { Metadata } from 'next';
import { isGeneralServerSide } from '@gitroom/helpers/utils/is.general.server.side';
export const metadata: Metadata = {
  title: `${isGeneralServerSide() ? 'Postiz' : 'Gitroom'} Login`,
  description: '',
};
export default async function Auth() {
  // MASTERCONF: the generic OAuth provider is the only way in: straight to it.
  if (process.env.POSTIZ_GENERIC_OAUTH) {
    return <OidcRedirect />;
  }
  return <Login />;
}
