# MasterConf fork of Postiz

`masterconf/postiz-app` is Postiz (`gitroomhq/postiz-app`) with the My MasterConf look. It serves
`marketing.masterconf.com`, deployed by `masterconf/platform_ops` (`compose.marketing.yml`).

## Branches

- `main`: an untouched copy of upstream's `main` (GitHub's « Sync fork » button).
- `masterconf`: the branch we build and deploy, the upstream release named in `masterconf/UPSTREAM_VERSION` plus our changes.

## Our changes (keep them small, so upstream releases merge cleanly)

Every change is marked `MASTERCONF`.

| File | Change |
|---|---|
| `apps/frontend/src/app/masterconf.scss` | the My MasterConf colours (Lumière look of `masterconf/my_masterconf` `src/styles/tokens.css`), light and dark, the card shadow and radius, pill primary buttons; overrides `colors.scss` without editing it |
| `apps/frontend/src/app/global.scss` | one line importing `masterconf.scss` |
| `apps/frontend/src/components/new-layout/logo.tsx` | the My MasterConf icon in the side menu |
| `apps/frontend/public/{favicon.ico,favicon.png,postiz-fav.png,logo.svg,postiz.svg,logo-text.svg,postiz-text.svg}` | My MasterConf logos and favicons |
| `apps/frontend/src/app/(app)/layout.tsx` and the five `useCookie('mode', …)` | light mode by default (the dark mode stays available) |
| `.github/workflows/masterconf-*.yml`, `masterconf/` | our image build and the upstream sync |

## Image

`masterconf-image.yml` builds `ghcr.io/masterconf/postiz-app:<upstream version>-mc.<run number>` (and `masterconf-latest`)
on every push to `masterconf`. To deploy it, set that tag in `platform_ops` `compose.marketing.yml`.

## Upstream releases

`masterconf-sync.yml` checks upstream's releases every day. When a newer one exists, it merges it into a branch
`sync/<version>`, updates `UPSTREAM_VERSION` and opens a pull request to `masterconf`. Merging it builds the new image.
The backend patches of `platform_ops` (`marketing/postiz-patches/`) are copies of files of one release: they must be
re-applied on the new version before the deploy (see their README).
