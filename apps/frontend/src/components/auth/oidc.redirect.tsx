'use client';

// MASTERCONF: with the generic OAuth provider as the only way in, the sign-in page sends the visitor straight to the
// provider, without a button to click. A visitor sent back here within 30 seconds (the provider refused, or came back
// without a session) is not sent again: the page shows the link instead, so it never loops.
import { useCallback, useEffect } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useVariables } from '@gitroom/react/helpers/variable.context';
import { useT } from '@gitroom/react/translation/get.transation.service.client';

const LAST_REDIRECT_KEY = 'oidc-redirect-at';
const LOOP_GUARD_MS = 30_000;

export const OidcRedirect = () => {
  const fetch = useFetch();
  const { oauthDisplayName } = useVariables();
  const t = useT();

  const gotoLogin = useCallback(async () => {
    try {
      const response = await fetch('/auth/oauth/GENERIC');
      if (!response.ok) {
        throw new Error(
          `Login link request failed with status ${response.status}`
        );
      }
      try {
        sessionStorage.setItem(LAST_REDIRECT_KEY, String(Date.now()));
      } catch {
        // no storage: the redirect still works, only the loop guard is lost
      }
      window.location.replace(await response.text());
    } catch (error) {
      console.error('Failed to get generic oauth login link:', error);
    }
  }, []);

  useEffect(() => {
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(LAST_REDIRECT_KEY) || 0);
    } catch {
      last = 0;
    }
    if (Date.now() - last > LOOP_GUARD_MS) {
      gotoLogin();
    }
  }, []);

  return (
    <div className="flex flex-col items-center gap-[12px] text-center w-full">
      <div className="text-[18px] font-[500]">
        {t('signing_in_with', 'Signing in with')}{' '}
        {oauthDisplayName || 'OAuth'}…
      </div>
      <button
        type="button"
        onClick={gotoLogin}
        className="text-[14px] underline hover:font-bold"
      >
        {t('sign_in_if_nothing_happens', 'If nothing happens, click here')}
      </button>
    </div>
  );
};
