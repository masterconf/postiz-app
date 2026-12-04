// MASTERCONF: the social networks' applications (an identifier and a secret per network) are set by the platform's super-root
// in the MasterConf admin console (Plateforme › Réseaux sociaux), stored encrypted by the platform, and read here server to
// server: GET MASTERCONF_SOCIAL_APPLICATIONS_URL with the header X-Marketing-Key: MASTERCONF_MARKETING_KEY (both given by the
// marketing deploy). Each configured network is written into process.env under the names the providers already read
// (FACEBOOK_APP_ID…), so no provider changes; a network the platform does not hold keeps the value the container started
// with (or none). Read at start, then every minute: a key saved in the console reaches Postiz within a minute.
// Nothing is configured, or the platform does not answer: the environment stays as it is. Secrets are never logged.
import { Logger } from '@nestjs/common';

const logger = new Logger('MasterconfSocialApplications');
const REFRESH_MS = 60_000;
const TIMEOUT_MS = 8_000;

/** The environment names of each network's identifier and secret, as Postiz's providers read them. */
const NAMES: Record<string, [string, string]> = {
  FACEBOOK: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
  INSTAGRAM: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
  THREADS: ['THREADS_APP_ID', 'THREADS_APP_SECRET'],
  LINKEDIN: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
  X: ['X_API_KEY', 'X_API_SECRET'],
  YOUTUBE: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
  TIKTOK: ['TIKTOK_CLIENT_ID', 'TIKTOK_CLIENT_SECRET'],
  PINTEREST: ['PINTEREST_CLIENT_ID', 'PINTEREST_CLIENT_SECRET'],
};

/** The values the container started with: what a network falls back to when the platform does not hold it. */
const started: Record<string, string | undefined> = Object.fromEntries(
  Object.values(NAMES)
    .flat()
    .map((name) => [name, process.env[name]])
);

interface Application {
  network: string;
  clientId: string;
  clientSecret: string;
}

/** Writes the platform's applications into process.env; the networks it does not hold go back to their start value. */
export function applySocialApplications(applications: Application[]) {
  const held = new Map(applications.map((a) => [a.network, a]));
  for (const [network, [idName, secretName]] of Object.entries(NAMES)) {
    const application = held.get(network);
    for (const [name, value] of [
      [idName, application?.clientId ?? started[idName]],
      [secretName, application?.clientSecret ?? started[secretName]],
    ] as const) {
      if (value) {
        process.env[name] = value;
      } else {
        delete process.env[name];
      }
    }
  }
}

async function refresh(url: string, key: string) {
  try {
    const response = await fetch(url, {
      headers: { 'X-Marketing-Key': key, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.warn(`social applications not read: HTTP ${response.status}`);
      return;
    }
    const body = (await response.json()) as { applications?: Application[] };
    const applications = (body?.applications || []).filter(
      (a) => a && NAMES[a.network] && a.clientId && a.clientSecret
    );
    applySocialApplications(applications);
  } catch (err) {
    logger.warn(
      `social applications not read: ${err instanceof Error ? err.name : 'error'}`
    );
  }
}

/** Reads the applications once (awaited, bounded by the timeout), then every minute. Never throws. */
export async function startMasterconfSocialApplications() {
  const { MASTERCONF_SOCIAL_APPLICATIONS_URL: url, MASTERCONF_MARKETING_KEY: key } =
    process.env;
  if (!url || !key) {
    return;
  }
  await refresh(url, key);
  setInterval(() => refresh(url, key), REFRESH_MS).unref();
}
