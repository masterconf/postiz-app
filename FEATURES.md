> Référentiel des fonctionnalités de postiz-app — tenu par postiz-lead, mis à jour dans chaque PR qui touche une fonctionnalité (règle : masterconf-common:lead-playbook → Référentiel des fonctionnalités).

Postiz (version amont dans `masterconf/UPSTREAM_VERSION`) et les ajouts MasterConf (code marqué `MASTERCONF`, détail dans `masterconf/README.md`). Chemins : `apps/backend/src/api/routes/` pour les contrôleurs, `libraries/nestjs-libraries/src/` (« lib ») pour les services, `apps/frontend/src/` pour les écrans, `apps/orchestrator/src/` pour Temporal. « Facturation active » = `STRIPE_PUBLISHABLE_KEY`/`STRIPE_SECRET_KEY` définies ; sans elles, tout est illimité (tier ULTIMATE).

## Spécificités MasterConf

- **Connexion MasterConf (Keycloak)** — `/auth` et `/auth/login` envoient directement vers l'OAuth générique (garde-fou anti-boucle 30 s), page d'auth épurée ; un espace Postiz par organisation MasterConf (`Organization.masterconfRef` = claim `organization_ref`), partagé par ses membres : la première connexion de l'organisation crée l'espace (nommé d'après l'organisation, claims), les suivantes y ajoutent la personne (rôle ADMIN) et le rendent actif, un espace créé avant le rattachement est repris par son créateur ; la session Postiz ne tient que tant que Keycloak renouvelle celle de la personne (compte désactivé ou retiré de MasterConf → déconnexion, Keycloak injoignable → session gardée) ; `GET /auth/oauth/GENERIC?redirect=1` répond en 302 pour la connexion automatique de la passerelle ; utilisateur ; `components/auth/oidc.redirect.tsx`, `app/(app)/auth/`, `auth.controller.ts`, `services/auth/providers/oauth.provider.ts`, `auth.service.ts`, `auth.middleware.ts`, `lib/chat/masterconf.mcp.ts` ; dépend de platform_ops (Keycloak, route APISIX `marketing-sign-in-route`, `POSTIZ_GENERIC_OAUTH`, `POSTIZ_OAUTH_*` dans `compose.marketing.yml`).
- **Applications des réseaux sociaux pilotées par la plateforme** — identifiants et secrets d'application (Facebook, Instagram, Threads, LinkedIn, X, YouTube, TikTok, Pinterest) lus au démarrage puis chaque minute et injectés dans l'environnement ; exploitant ; `lib/integrations/masterconf.social.applications.ts`, appelé par `apps/backend/src/main.ts` et `apps/orchestrator/src/main.ts` ; dépend de la plateforme MasterConf (console › Plateforme › Réseaux sociaux) et de platform_ops (`MASTERCONF_SOCIAL_APPLICATIONS_URL`, `MASTERCONF_MARKETING_KEY`).
- **Outils MasterConf de l'agent** — l'agent IA lit l'organisation MasterConf de l'utilisateur (événements, inscriptions, appels à communications) via les outils `masterconf_*`, avec sa session Keycloak gardée chiffrée dans Redis (30 j), seulement dans l'espace de sa propre organisation (jamais dans un espace où il est invité) ; utilisateur connecté via MasterConf ; `lib/chat/masterconf.mcp.ts`, `lib/chat/load.tools.service.ts`, `copilot.controller.ts` ; dépend de mcp_server ; actif si `MASTERCONF_MCP_URL`.
- **Recherche d'images libres** — outil de l'agent qui cherche des images sous licence libre (Openverse) pour illustrer un post ; utilisateur ; `lib/chat/tools/search.free.images.tool.ts`.
- **Apparence My MasterConf** — couleurs Lumière (clair et sombre), boutons pilule, icône My MasterConf dans le menu, logos et favicons ; mode clair par défaut ; tous ; `app/masterconf.scss`, `components/new-layout/logo.tsx`, `apps/frontend/public/` ; reprend les jetons de my_masterconf.
- **Image Docker et déploiement** — `ci-cd.yml` construit l'image sur PR et publie `ghcr.io/masterconf/postiz-app:<version amont>-mc.<n>` sur `masterconf` (rien pour un changement doc/agents seul) ; exploitant ; `.github/workflows/ci-cd.yml` ; déployée par platform_ops (`compose.marketing.yml`, patches backend `marketing/postiz-patches/`) sur `marketing.masterconf.com`.

## Comptes & authentification

- **Inscription et connexion e-mail** — création de l'organisation et du premier utilisateur, activation par e-mail (renvoi possible), mot de passe oublié, cookie `auth` ; visiteur ; `/auth`, `/auth/login`, `/auth/activate[/code]`, `/auth/forgot[/token]`, `auth.controller.ts` `/auth`, `services/auth/auth.service.ts` ; `DISABLE_REGISTRATION` (inscription seulement sans organisation existante, GENERIC toujours ouvert), `DISALLOW_PLUS`.
- **Connexion par fournisseurs tiers** — GitHub, Google, Apple, Farcaster (Neynar), portefeuille Web3, OAuth générique (OIDC), callback d'app mobile ; visiteur ; `auth.controller.ts` `/auth/oauth/:provider`, `services/auth/providers/` ; chacun actif si ses variables sont définies (`GITHUB_*`, `YOUTUBE_CLIENT_*`, `APPLE_APP_BUNDLE_ID`, `NEYNAR_SECRET_KEY`, `POSTIZ_OAUTH_*`, `MOBILE_APP_SCHEME`), portefeuille si facturation active.
- **Session** — JWT, organisation active (cookie/en-tête `showorg`), utilisateurs désactivés écartés, limitation de débit Redis ; tous ; `services/auth/auth.middleware.ts`, `app.module.ts` ; `API_LIMIT` (90/h par défaut).
- **Profil et préférences** — profil (`/user/self` : rôle, tier, super-admin), infos personnelles, fuseau horaire (auto ou choisi), préférences d'e-mails (succès, échec, série), déconnexion ; utilisateur ; `/settings` (Global Settings), `users.controller.ts` `/user`, `components/settings/`.
- **Suppression de compte** — aperçu puis suppression avec annulation de la facturation, impossible en impersonation ; utilisateur ; `/settings`, `/user/delete-account[-info]`.
- **Attribution et suivi marketing** — paramètres d'URL gardés jusqu'à l'inscription, leads DataFast/LeadJourney, Facebook Pixel/CAPI ; exploitant ; `/auth/attribution`, `/public/t`, `/user/t`, `lib/services/attribution/`, `lib/track/` ; actif si `DATAFAST_API_KEY`, `LEADJOURNEY_*`, `FACEBOOK_PIXEL_ACCESS_TOKEN`.

## Organisations & équipes

- **Multi-organisation** — liste, changement d'organisation active, adhésion par lien d'invitation ; utilisateur ; sélecteur de la barre du haut, `/user/organizations`, `/user/change-org`, `/user/join-org`.
- **Équipe** — invitation par e-mail ou lien (rôle USER ou ADMIN), retrait de membres ; admin d'organisation ; `/settings` onglet Équipes, `settings.controller.ts` `/settings/team` ; nombre de membres selon l'abonnement.
- **Comptes partenaires (enterprise)** — par JWT signé : création d'un utilisateur pour un SaaS partenaire, URL OAuth de connexion d'un canal avec webhook de retour, suppression d'un canal ; partenaire ; `enterprise.controller.ts` `/enterprise`.

## Canaux (intégrations)

- **Catalogue des canaux** — 35 fournisseurs : X, LinkedIn (profil, page), Facebook, Instagram (via Facebook, standalone), Threads, YouTube, TikTok (perso, Business), Pinterest, Google My Business, Reddit, Tumblr, VK, MeWe, Bluesky, Mastodon, Lemmy, Farcaster, Nostr, Discord, Slack, Telegram, Skool, Whop, Moltbook, Twitch, Kick, Dribbble, Medium, Dev.to, Hashnode, WordPress, Listmonk ; utilisateur ; `lib/integrations/social/*.provider.ts`, `lib/integrations/integration.manager.ts` ; `HIDDEN_PROVIDERS` masque, `MIGRATE_PROVIDERS` migre vers un autre fournisseur.
- **Connexion d'un canal** — OAuth (choix de page ou compte après OAuth pour Facebook, Instagram, LinkedIn Page, YouTube, GMB, Tumblr), champs personnalisés (instance, clé API), extension Chrome (Skool), 409 si scopes manquants ; utilisateur ; `/launches` (ajout), retour `/integrations/social/[provider]`, `integrations.controller.ts`, `no.auth.integrations.controller.ts` `/integrations` ; nombre de canaux selon l'abonnement.
- **Gestion d'un canal** — renommer, avatar et pseudo du bot (Discord, Slack), préférences, créneaux horaires, réglages propres au fournisseur, groupe, reconnecter, activer, désactiver, supprimer (avec ses posts) ; utilisateur ; `components/launches/menu/`, `/integrations/:id/*`.
- **Clients** — regroupement des canaux par client, filtre du calendrier et de l'éditeur ; utilisateur (agence) ; `components/launches/select.customer.tsx`, `/integrations/customers`.
- **Lien de connexion partageable** — page publique qui permet à une personne sans compte de connecter son canal à l'organisation (limitée par IP et quota) ; visiteur via lien ; `/integrations/connect/[token]`, `/integrations/public/connect/:token`, créé par `/public/v1/integrations/connect` ou le MCP.
- **Fonctions de fournisseur et mentions** — appels aux fonctions d'un fournisseur (listes de boards, subreddits…, `@Tool`/`@DashboardFunction`) et autocomplétion des mentions (X, LinkedIn, Bluesky, Threads, Discord) ; utilisateur, agent IA ; `/integrations/function`, `/integrations/mentions`.
- **Pont mobile** — écrans d'ajout et de réglage de canal pour l'app native (`?loggedAuth`) ; utilisateur ; `/provider/add`, `/provider/[p]`.
- **Aides propres** — identifiant du bot Telegram, inscription d'agent Moltbook ; utilisateur ; `/integrations/telegram/updates`, `/integrations/moltbook/*`.

## Publications & calendrier

- **Calendrier** — vues Jour, Semaine, Mois, Liste ; filtres (planifiés, brouillons, publiés, canaux) ; glisser-déposer ; groupes de canaux ; badge d'origine (WEB, API, MCP, AUTOPOST, CLI) ; utilisateur ; `/launches`, `components/launches/`, `posts.controller.ts` `GET /posts`, `/posts/list`.
- **Éditeur de post** — texte riche, contenu global ou par réseau, aperçu, fils et commentaires avec délai, compteur par réseau, réglages par canal validés avant envoi ; utilisateur ; `components/new-launch/`, `POST /posts`, `/posts/valid` ; posts par mois selon l'abonnement.
- **Planification** — date, publication immédiate, brouillon, répétition (`intervalInDays`), tags colorés, recherche du prochain créneau libre ; utilisateur ; `components/launches/repeat.component.tsx`, `/posts/tags`, `/posts/find-slot`.
- **Actions sur un post** — ouvrir, dupliquer, supprimer, reprogrammer, republier, statistiques, rattacher l'ID de publication manquant ; utilisateur ; `components/launches/calendar.tsx`, `/posts/:id/date`, `/posts/:id/release-id`, `DELETE /posts/:group`.
- **Sets** — modèles de canaux et réglages proposés à la création d'un post ; utilisateur ; `/settings` onglet Sets, `components/sets/`, `sets.controller.ts` `/sets` ; abonnement payant.
- **Signatures** — signatures insérées (ou ajoutées automatiquement) dans l'éditeur, une par défaut ; utilisateur ; `components/signature.tsx`, `signature.controller.ts` `/signatures` ; abonnement payant.
- **Aperçu public et relecture** — page publique d'un post, commentaires de relecture sans compte (réponses, résolution) et commentaires internes ; relecteur externe, utilisateur ; `/p/[id]`, `components/preview/`, `public.controller.ts` `/public/posts/:id`, `/posts/:id/comments`.
- **Modale autonome** — création de post hors de l'application (iframe de l'extension) ; utilisateur ; `/modal/[style]/[platform]`, `components/standalone-modal/`.

## Médias

- **Médiathèque** — envoi (Uppy, multipart), recherche, sélection multiple, suppression, texte alternatif, miniatures, statut de traitement ; utilisateur ; `/media`, `components/media/`, `media.controller.ts` `/media`, `lib/upload/`.
- **Design Media** — éditeur graphique intégré (Polotno) ; utilisateur ; `components/launches/polonto.tsx`.
- **Widget d'upload MCP** — envoi depuis l'iframe d'un hôte MCP par ticket de session ; agent IA ; `media.widget.controller.ts` `/media-widget`.
- **Services tiers** — HeyGen (vidéos d'avatar), Reel.Farm (vidéos UGC), HubSpot : clé API, génération ou import vers la médiathèque ; utilisateur ; `/settings` onglet Intégrations, `components/third-parties/`, `third-party.controller.ts` `/third-party`, `lib/3rdparties/`.
- **Normalisation des médias** — adaptation d'un média importé aux limites des plateformes par un job RunPod ; utilisateur ; `process.media.workflow.ts`, `lib/upload/runpod.media.processor.ts` ; actif si `STORAGE_PROVIDER=cloudflare` et `RUNPOD_*`.

## IA & agents

- **Agent conversationnel** — chat CopilotKit et agent Mastra « postiz » (mémoire Postgres) qui liste les canaux, planifie et supprime des posts, génère images et vidéos, fait du clipping, gère les médias ; utilisateur ; `/agents`, `/agents/[id]`, `components/agents/`, `copilot.controller.ts` `/copilot`, `lib/chat/` ; actif si `OPENAI_API_KEY`, selon l'abonnement.
- **Assistant de l'éditeur** — popup CopilotKit qui remplit ou modifie posts et commentaires ; utilisateur ; `components/new-launch/manage.modal.tsx`.
- **Générateur de posts** — recherche de sujet (LangGraph, Tavily), posts courts, longs ou en fil, images, créneau ; utilisateur ; `components/launches/generator/`, `/posts/generator`, `lib/agent/agent.graph.service.ts` ; `OPENAI_API_KEY`, `TAVILY_API_KEY`, tier IA ; base de posts de référence alimentée par `/public/agent` (`AGENT_API_KEY`).
- **Images IA** — génération d'image depuis un prompt (avec amélioration du prompt) vers la médiathèque, crédits `ai_images` ; utilisateur ; `components/launches/ai.image.tsx`, `/media/generate-image*`, `lib/openai/` ; `OPENAI_API_KEY`.
- **Vidéos IA** — « Image Text Slides » (Fal, ElevenLabs, Transloadit) et « Seedance 2.0 » (EvoLink), en workflow asynchrone, crédits `ai_videos` ; utilisateur, agent IA ; `components/videos/`, `/media/generate-video`, `lib/videos/`, `generate.video.workflow.ts` ; actif selon `FAL_KEY`, `ELEVENSLABS_API_KEY`, `TRANSLOADIT_*`, `EVOLINK_API_KEY`.
- **Clipping vidéo** — découpe d'une longue vidéo YouTube en clips verticaux sous-titrés (transcription Deepgram, choix par l'IA) en brouillons, minutes décomptées ; utilisateur, agent IA ; `clipping.controller.ts` `/clipping`, `clipping.workflow.ts`, `lib/database/prisma/clipping/` ; `STORAGE_PROVIDER=cloudflare`, `RUNPOD_*`, `DEEPGRAM_API_KEY`, `OPENAI_API_KEY`.
- **Crédits IA** — solde par type (images, vidéos, minutes de clipping) ; utilisateur ; `/copilot/credits`.

## API publique, OAuth & MCP

- **API publique REST v1** — par clé API d'organisation ou jeton OAuth `pos_` : médias, posts, créneaux, canaux et groupes, connexion de canal, fonctions de fournisseur, analytique, notifications, vidéo, clipping ; développeur ; `/settings` onglet Dev (clé, rotation `/user/api-key/rotate`), `apps/backend/src/public-api/routes/v1/` `/public/v1` ; abonnement si facturation active ; `RESTRICT_UPLOAD_DOMAINS`, `CANVA_APP_ORIGIN`.
- **Serveur OAuth 2 Postiz** — enregistrement dynamique de clients, autorisation PKCE avec consentement, jetons, userinfo/OIDC, `.well-known` ; applications OAuth de l'organisation et applications approuvées (révocation) ; développeur, agent IA ; `/oauth/authorize`, `oauth.controller.ts` `/oauth`, `oauth-app.controller.ts`, `approved-apps.controller.ts`, `/settings` onglet Apps.
- **Serveur MCP** — outils de l'agent en MCP (`/mcp`, `/mcp/:apiKey`, SSE, variantes OAuth dont Claude sans génération média, ChatGPT, HubSpot) avec widgets `ui://` ; agent IA externe ; `lib/chat/start.mcp.ts` ; `MCP_ONLY` ne démarre que le MCP.
- **Relais MCP auto-hébergé** — Postiz Cloud relaie les appels vers une instance auto-hébergée (jetons `psh_`) ; utilisateur auto-hébergé ; `lib/chat/mcp.relay.service.ts`, `/oauth/authorize/self-hosted` ; `MCP_SELF_HOSTED_RELAY=true`.
- **API de support** — recherche d'utilisateurs, chronologie de débogage d'un post, santé des canaux, remise à zéro des crédits, en-tête `x-postiz-org` ; super-admin ; `/public/v1/users`, `/public/v1/debug/*`, `super.admin.guard.ts`.

## Automatisations

- **Webhooks sortants** — URL appelées après publication, pour tous les canaux ou certains, envoi de test ; utilisateur ; `/settings` onglet Webhooks, `webhooks.controller.ts` `/webhooks`, activité `sendWebhooks` ; nombre selon l'abonnement.
- **Autopost RSS** — flux RSS/URL lu chaque heure, chaque nouvel élément devient un post planifié (texte et image IA en option) ; utilisateur ; `/settings` onglet Auto Post, `autopost.controller.ts` `/autopost`, `autopost.workflow.ts` ; IA si `OPENAI_API_KEY`, selon l'abonnement.
- **Plugs** — automatisations par canal après publication : auto-repost ou auto-plug selon un seuil (X, Bluesky, LinkedIn Page, Threads), actions d'autres comptes (commentaires, reposts LinkedIn et X) ; utilisateur ; `/settings` onglet Plugs (`/plugs`), `components/plugs/`, `/integrations/plug/list`, `/integrations/:id/plugs`.

## Analytique & liens courts

- **Analytique** — statistiques par canal et par post sur 7, 30 ou 90 jours (X, Facebook, Instagram, LinkedIn Page, Threads, YouTube, GMB, Pinterest, TikTok ; par post aussi Dribbble) ; utilisateur ; `/analytics`, `components/platform-analytics/`, `analytics.controller.ts` `/analytics`, `/posts/:id/statistics`.
- **Liens courts** — raccourcissement des liens d'un post (préférence Ask/Yes/No de l'organisation) et clics ; utilisateur ; `/settings/shortlink`, `/posts/should-shortlink`, `lib/short-linking/` ; premier fournisseur configuré parmi `DUB_TOKEN`, `SHORT_IO_SECRET_KEY`, `KUTT_API_KEY`, `LINK_DRIP_API_KEY`.

## Notifications & e-mails

- **Notifications in-app** — compteur et liste par organisation ; utilisateur ; cloche de la barre du haut, `notifications.controller.ts` `/notifications`.
- **E-mails** — activation, réinitialisation, invitations, notifications ; digest horaire groupé selon les préférences ; files à débit limité ; utilisateur ; `lib/services/email.service.ts`, `send.email.workflow.ts`, `digest.email.workflow.ts` ; `EMAIL_PROVIDER` (Resend, SMTP, SES), aucun envoi sans fournisseur.
- **Série de publication (streak)** — compteur de jours consécutifs avec post et e-mail avant rupture ; utilisateur ; barre du haut, `streak.workflow.ts`.
- **Newsletter** — inscription des nouveaux comptes ; exploitant ; `lib/newsletter/` ; `BEEHIIVE_*` ou `LISTMONK_*`.

## Facturation

Active seulement si la facturation est active.

- **Abonnement** — choix du plan (mensuel, annuel), changement, moyen de paiement, coupon, fin d'essai, annulation, factures ; premier abonnement obligatoire sur instance générale ; admin d'organisation ; `/billing`, `components/billing/`, `billing.controller.ts` `/billing`, `/user/subscription` ; Stripe (web), RevenueCat (mobile).
- **Offre à vie** — réclamer ou consulter un forfait à vie ; admin d'organisation ; `/billing/lifetime`.
- **Webhooks de paiement** — événements Stripe et autres fournisseurs ; exploitant ; `stripe.controller.ts` `/stripe`, `payment.controller.ts` `/payment/:provider`.
- **Modification externe d'abonnement** — un système externe change le plan par JWT signé ; exploitant ; `/public/modify-subscription`.
- **Remboursement Chatbase** — aperçu, remboursement et annulation ; admin d'organisation ; `/billing/chatbase-refund` ; `CHATBASE_TOKEN`.
- **Affiliation** — lien vers le programme d'affiliation Postiz ; menu latéral.

## Administration

Réservée au super-admin.

- **Barre super-admin** — impersonation, abonnement gratuit, coupons, remboursements, annulation, annonce, ajout direct d'un membre, import d'un post de debug, export de debug d'un groupe ; `components/layout/impersonate.tsx`, `/user/impersonate`, `/billing/*`, `/settings/team/add`, `/posts/group/:group/debug-export`.
- **Erreurs et statistiques** — erreurs de publication filtrables, statistiques de la plateforme par période ; `/admin/errors`, `/admin/stats`, `admin.controller.ts` `/admin`.
- **Annonces** — bannière lue par tous, créée et supprimée par le super-admin ; `components/layout/announcement.banner.tsx`, `announcements.controller.ts`.

## Interface

- **Coque** — menu latéral (Calendrier, Agent, Analytique, Médias, Affiliation, Facturation, Paramètres ; tiroir sur mobile), barre du haut ; utilisateur ; `components/new-layout/layout.component.tsx`, `components/layout/top.menu.tsx`.
- **Thème** — clair ou sombre, cookie `mode` ; utilisateur ; `components/layout/mode.component.tsx`.
- **Langues** — 14 langues (en, he, ru, zh, fr, es, pt, de, it, ja, ko, ar, tr, vi), RTL pour he et ar, cookie `i18next` ; utilisateur ; `libraries/react-shared-libraries/src/translation/`.
- **Onboarding** — assistant en étapes (canaux, agent IA via MCP/CLI/clé API, vidéo) ouvert par `?onboarding` ; nouvel utilisateur ; `components/onboarding/`.
- **Support et feedback** — Discord ou Chatbase, feedback Sentry ; utilisateur ; `components/layout/support.tsx` ; selon la configuration.

## Traitements de fond (Temporal)

- **Publication planifiée** — attend l'heure, publie le post puis commentaires et fil, suit les publications asynchrones, rafraîchit le jeton et réessaie sans republier, met en erreur et notifie, lance plugs, webhooks, répétition et streak ; utilisateur ; `workflows/post-workflows/post.workflow.v1.1.2.ts`, `activities/post.activity.ts` ; versions antérieures gardées pour les exécutions en cours.
- **Rattrapage des posts manqués** — relance chaque heure les posts restés en file ; exploitant ; `missing.post.workflow.ts` ; actif si `RUN_CRON`.
- **Rafraîchissement des jetons** — rafraîchit à l'expiration, sinon canal « à reconnecter » et notification ; utilisateur ; `refresh.token.workflow.ts`.
- **Chiffrement des jetons** — chiffrement local ou AWS KMS ; workflow de chiffrement rétroactif lancé à la main ; exploitant ; `lib/services/encryption.service.ts`, `encrypt.tokens.workflow.ts` ; `ENCRYPTION_*`.
- **Workers et files** — file `main` pour les workflows, une file d'activités par famille de fournisseurs, concurrence répartie ; exploitant ; `lib/temporal/`, `apps/orchestrator/src/health.controller.ts` ; `TEMPORAL_*`, `EXCLUDE_QUEUE`, `WORKER_CONCURRENCY_DIVIDER`.

## Outils & exploitation

- **Extension navigateur** — extension Chrome (MV3) qui récupère et rafraîchit les cookies de session des réseaux sans API (Skool) ; utilisateur ; `apps/extension/`.
- **SDK Node** — client de l'API publique (`@postiz/node`) ; développeur ; `apps/sdk/`.
- **Commandes serveur** — `config:check`, `refresh` (tous les jetons), `run:agent` ; exploitant ; `apps/commands/src/tasks/`.
- **Stockage** — disque local ou Cloudflare R2/S3 (multipart, URL présignées) ; exploitant ; `lib/upload/` ; `STORAGE_PROVIDER`, `UPLOAD_DIRECTORY`, `CLOUDFLARE_*`.
- **Supervision** — santé des files, vérification de configuration au démarrage, Sentry ; exploitant ; `root.controller.ts`, `monitor.controller.ts` `/monitor/queue/:name`, `lib/sentry/` ; `NEXT_PUBLIC_SENTRY_DSN`.
- **Pile d'exécution** — Postiz (nginx + pm2), Postgres, Redis (simulé sans `REDIS_URL`), Temporal (Postgres, Elasticsearch, UI) ; exploitant ; `docker-compose.yaml`, `var/docker/`, `dynamicconfig/` ; en production, la pile est celle de platform_ops (`compose.marketing.yml`).
