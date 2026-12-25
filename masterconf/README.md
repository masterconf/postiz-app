# Masterconf fork of Postiz

`masterconf/postiz-app` is Postiz (`gitroomhq/postiz-app`) with the My Masterconf look. It serves
`marketing.masterconf.com`, deployed by `masterconf/platform_ops` (`compose.marketing.yml`).

## Branches

- `main`: an untouched copy of upstream's `main` (GitHub's « Sync fork » button).
- `masterconf`: the branch we build and deploy, the upstream release named in `masterconf/UPSTREAM_VERSION` plus our changes.

## Our changes (keep them small, so upstream releases merge cleanly)

Every change is marked `MASTERCONF`.

| File | Change |
|---|---|
| `apps/frontend/src/app/masterconf.scss` | the My Masterconf colours (Lumière look of `masterconf/my_masterconf` `src/styles/tokens.css`), light and dark, the card shadow and radius, pill primary buttons; overrides `colors.scss` without editing it |
| `apps/frontend/src/app/global.scss` | one line importing `masterconf.scss` |
| `apps/frontend/src/components/new-layout/logo.tsx` | the My Masterconf icon in the side menu |
| `apps/frontend/public/{favicon.ico,favicon.png,postiz-fav.png,logo.svg,postiz.svg,logo-text.svg,postiz-text.svg}` | My Masterconf logos and favicons |
| `apps/frontend/src/app/(app)/layout.tsx` and the five `useCookie('mode', …)` | light mode by default (the dark mode stays available) |
| `libraries/nestjs-libraries/src/database/prisma/schema.prisma`, `organizations/organization.{repository,service}.ts`, `apps/backend/src/services/auth/{auth.service,auth.middleware,providers.interface,providers/oauth.provider}.ts` | Masterconf sign-in: one workspace per Masterconf organization (`Organization.masterconfRef`, claim `organization_ref`) shared by its members; Postiz's session holds only while Keycloak renews the user's session |
| `libraries/nestjs-libraries/src/chat/{masterconf.mcp,load.tools.service}.ts`, `apps/backend/src/api/routes/copilot.controller.ts` | the agent's Masterconf tools (the user's Keycloak session), only in the workspace of the user's own organization |
| `.github/workflows/ci-cd.yml` (the only workflow), `masterconf/` | our CI/CD; upstream's workflows are removed |
| `.claude/agents/postiz-lead.md` | our lead agent, started by the platform lead of `masterconf_platform` |
| `CLAUDE.md` | one section at the end, between `MASTERCONF` markers: our lead, the default branch, work trees, the merge lock who talks to whom and the feature registry rule |
| `FEATURES.md` | the feature registry (Postiz's features and ours), kept up to date by our lead |

## CI/CD

`ci-cd.yml` is the repository's only workflow (GitHub-hosted runners). On a pull request to `masterconf` it
runs nothing while the pull request is a draft; once it is ready, it checks the `Review:` verdict line of its description (code review, `lead-playbook`
§ 5b), then builds the image (nothing published). On a push to `masterconf` it builds and publishes, in the `PRD` environment,
`ghcr.io/masterconf/postiz-app:<upstream version>-mc.<number>` (and `masterconf-latest`). To deploy it, set that tag in
`platform_ops` `compose.marketing.yml`.

A change that touches only documentation, the AI agents' configuration or the GitHub configuration (`**.md`,
`docs/**`, `LICENSE`, `.claude/**`, `.github/**` with `ci-cd.yml` itself: the `paths-ignore` of `ci-cd.yml`) runs
nothing, neither on its pull request nor after its merge: none of these files reaches the image. A workflow change
alone is therefore first run by the next code change. Any other file in the same change runs everything.

## Upstream releases

To take a newer Postiz release, merge its tag (`gitroomhq/postiz-app`) into a branch cut from `masterconf`, update
`UPSTREAM_VERSION` and open a pull request to `masterconf`. The backend patches of `platform_ops`
(`marketing/postiz-patches/`) are copies of files of one release: they must be re-applied on the new version before the
deploy (see their README).
