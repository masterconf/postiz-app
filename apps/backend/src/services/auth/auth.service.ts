import { Injectable, Logger } from '@nestjs/common';
import { Provider, User } from '@prisma/client';
import { CreateOrgUserDto } from '@gitroom/nestjs-libraries/dtos/auth/create.org.user.dto';
import { LoginUserDto } from '@gitroom/nestjs-libraries/dtos/auth/login.user.dto';
import { UsersService } from '@gitroom/nestjs-libraries/database/prisma/users/users.service';
import { OrganizationService } from '@gitroom/nestjs-libraries/database/prisma/organizations/organization.service';
import { AuthService as AuthChecker } from '@gitroom/helpers/auth/auth.service';
import { AuthProviderManager } from '@gitroom/backend/services/auth/providers/providers.manager';
import dayjs from 'dayjs';
import { ForgotReturnPasswordDto } from '@gitroom/nestjs-libraries/dtos/auth/forgot-return.password.dto';
import { EmailService } from '@gitroom/nestjs-libraries/services/email.service';
import { NewsletterService } from '@gitroom/nestjs-libraries/newsletter/newsletter.service';
import { AttributionService } from '@gitroom/nestjs-libraries/services/attribution/attribution.service';

@Injectable()
export class AuthService {
  constructor(
    private _userService: UsersService,
    private _organizationService: OrganizationService,
    private _emailService: EmailService,
    private _providerManager: AuthProviderManager,
    private _attributionService: AttributionService
  ) {}
  async canRegister(provider: string) {
    if (
      process.env.DISABLE_REGISTRATION !== 'true' ||
      provider === Provider.GENERIC
    ) {
      return true;
    }

    return (await this._organizationService.getCount()) === 0;
  }

  async routeAuth(
    provider: Provider,
    body: CreateOrgUserDto | LoginUserDto,
    ip: string,
    userAgent: string,
    addToOrg?: boolean | { orgId: string; role: 'USER' | 'ADMIN'; id: string }
  ) {
    if (provider === Provider.LOCAL) {
      if (process.env.DISALLOW_PLUS && body.email.includes('+')) {
        throw new Error('Email with plus sign is not allowed');
      }
      if (body instanceof CreateOrgUserDto) {
        body.email = body.email.toLowerCase();
      }
      const user = await this._userService.getUserByEmail(body.email);
      if (body instanceof CreateOrgUserDto) {
        if (user) {
          throw new Error('Email already exists');
        }

        if (!(await this.canRegister(provider))) {
          throw new Error('Registration is disabled');
        }

        const create = await this._organizationService.createOrgAndUser(
          body,
          ip,
          userAgent
        );

        this._attributionService
          .lead(create.users[0].user, body.attribution)
          .catch((err) => {});

        const addedOrg =
          addToOrg && typeof addToOrg !== 'boolean'
            ? await this._organizationService.addUserToOrg(
                create.users[0].user.id,
                addToOrg.id,
                addToOrg.orgId,
                addToOrg.role
              )
            : false;

        const obj = { addedOrg, jwt: await this.jwt(create.users[0].user) };
        await this._emailService.sendEmailSync(
          body.email,
          'Activate your account',
          `Click <a href="${process.env.FRONTEND_URL}/auth/activate/${obj.jwt}">here</a> to activate your account`
        );
        return obj;
      }

      if (!user || !AuthChecker.comparePassword(body.password, user.password)) {
        throw new Error('Invalid user name or password');
      }

      // Existing user logging in with a valid team invite: join the inviting
      // org. Done BEFORE the activation gate on purpose, so a not-yet-activated
      // user still gets the membership recorded -- the same model as a brand-new
      // signup via invite, which is also added to the org while still
      // unactivated. Activation remains required to actually use it: the throw
      // below (and the auth middleware) keep an unactivated user out until they
      // verify their email.
      const addedOrg =
        addToOrg && typeof addToOrg !== 'boolean'
          ? await this._organizationService.addUserToOrg(
              user.id,
              addToOrg.id,
              addToOrg.orgId,
              addToOrg.role
            )
          : false;

      if (!user.activated) {
        throw new Error('User is not activated');
      }

      return { addedOrg, jwt: await this.jwt(user) };
    }

    const user = await this.loginOrRegisterProvider(
      provider,
      body as CreateOrgUserDto,
      ip,
      userAgent
    );

    const addedOrg =
      addToOrg && typeof addToOrg !== 'boolean'
        ? await this._organizationService.addUserToOrg(
            user.id,
            addToOrg.id,
            addToOrg.orgId,
            addToOrg.role
          )
        : false;
    return { addedOrg, jwt: await this.jwt(user) };
  }

  public getOrgFromCookie(cookie?: string) {
    if (!cookie) {
      return false;
    }

    try {
      const getOrg: any = AuthChecker.verifyJWT(cookie);
      if (
        typeof getOrg.orgId !== 'string' ||
        typeof getOrg.id !== 'string' ||
        !['USER', 'ADMIN'].includes(getOrg.role) ||
        !getOrg.timeLimit ||
        dayjs(getOrg.timeLimit).isBefore(dayjs())
      ) {
        return false;
      }

      return getOrg as {
        email: string;
        role: 'USER' | 'ADMIN';
        orgId: string;
        id: string;
      };
    } catch (err) {
      return false;
    }
  }

  private async loginOrRegisterProvider(
    provider: Provider,
    body: CreateOrgUserDto,
    ip: string,
    userAgent: string
  ) {
    const providerInstance = this._providerManager.getProvider(provider);
    const providerUser = await providerInstance.getUser(body.providerToken);

    if (!providerUser) {
      throw new Error('Invalid provider token');
    }

    const user = await this._userService.getUserByProvider(
      providerUser.id,
      provider
    );
    if (user) {
      // MASTERCONF: every sign-in joins the workspace of the user's MasterConf organization.
      await this.joinMasterconfOrganization(
        user.id,
        providerUser.organizationRef
      );
      return user;
    }

    if (!(await this.canRegister(provider))) {
      throw new Error('Registration is disabled');
    }

    // MASTERCONF: the MasterConf organization already has its workspace: the new user is created in it, as a member.
    const sharedUser = await this.createInMasterconfOrganization(
      provider,
      providerUser,
      ip,
      userAgent
    );
    if (sharedUser) {
      return sharedUser;
    }

    let create: Awaited<ReturnType<OrganizationService['createOrgAndUser']>>;
    try {
      create = await this._organizationService.createOrgAndUser(
        {
          // MASTERCONF: the provider's company (the MasterConf organization) wins over the one sent by the form.
          company: providerUser.company || body.company,
          // MASTERCONF: the new workspace belongs to the user's MasterConf organization.
          masterconfRef:
            provider === Provider.GENERIC
              ? providerUser.organizationRef
              : undefined,
          email: providerUser.email,
          password: '',
          provider,
          providerId: providerUser.id,
          datafast_visitor_id: body.datafast_visitor_id,
        },
        ip,
        userAgent
      );
    } catch (err) {
      // MASTERCONF: another first sign-in of the same organization created its workspace at the same time: join it.
      const joined = await this.createInMasterconfOrganization(
        provider,
        providerUser,
        ip,
        userAgent
      );
      if (joined) {
        return joined;
      }
      throw err;
    }

    this._track('register', providerUser.email, body.datafast_visitor_id).catch(
      (err) => {}
    );

    this._attributionService
      .lead(create.users[0].user, body.attribution)
      .catch((err) => {});

    await NewsletterService.register(providerUser.email);

    try {
      if (providerInstance?.postRegistration) {
        await providerInstance.postRegistration(body.providerToken, create.id);
      }
    } catch (err) {
      // Don't fail registration if postRegistration fails
    }

    return create.users[0].user;
  }

  private async _track(
    name: string,
    email: string,
    datafast_visitor_id: string
  ) {
    if (email && datafast_visitor_id && process.env.DATAFAST_API_KEY) {
      try {
        await fetch('https://datafa.st/api/v1/goals', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.DATAFAST_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            datafast_visitor_id: datafast_visitor_id,
            name: name,
            metadata: {
              email,
            },
          }),
        });
      } catch (err) {}
    }
  }

  async forgot(email: string) {
    const user = await this._userService.getUserByEmail(email);
    if (!user || user.providerName !== Provider.LOCAL) {
      return false;
    }

    const resetValues = AuthChecker.signJWT({
      id: user.id,
      expires: dayjs().add(20, 'minutes').format('YYYY-MM-DD HH:mm:ss'),
    });

    await this._emailService.sendEmailSync(
      user.email,
      'Reset your password',
      `You have requested to reset your password. <br />Click <a href="${process.env.FRONTEND_URL}/auth/forgot/${resetValues}">here</a> to reset your password<br />The link will expire in 20 minutes`
    );
  }

  forgotReturn(body: ForgotReturnPasswordDto) {
    const user = AuthChecker.verifyJWT(body.token) as {
      id: string;
      expires: string;
    };
    if (typeof user.id !== 'string' || dayjs(user.expires).isBefore(dayjs())) {
      return false;
    }

    return this._userService.updatePassword(user.id, body.password);
  }

  async activate(code: string, tracking: string) {
    const user = AuthChecker.verifyJWT(code) as {
      id: string;
      activated: boolean;
      email: string;
    };
    if (user.id && !user.activated) {
      const getUserAgain = await this._userService.getUserByEmail(user.email);
      if (getUserAgain.activated) {
        return false;
      }
      await this._userService.activateUser(user.id);
      user.activated = true;
      this._track('register', user.email, tracking).catch((err) => {});
      await NewsletterService.register(user.email);
      return this.jwt(user as any);
    }

    return false;
  }

  async resendActivationEmail(email: string) {
    const user = await this._userService.getUserByEmail(email);

    if (!user) {
      throw new Error('User not found');
    }

    if (user.activated) {
      throw new Error('Account is already activated');
    }

    const jwt = await this.jwt(user);

    await this._emailService.sendEmailSync(
      user.email,
      'Activate your account',
      `Click <a href="${process.env.FRONTEND_URL}/auth/activate/${jwt}">here</a> to activate your account`
    );

    return true;
  }

  oauthLink(provider: string, query?: any) {
    const providerInstance = this._providerManager.getProvider(provider);
    return providerInstance.generateLink(query);
  }

  async checkExists(
    provider: string,
    code: string,
    redirectUri?: string,
    state?: string,
    stateCookie?: string,
    addToOrg?: boolean | { orgId: string; role: 'USER' | 'ADMIN'; id: string }
  ) {
    // the mobile app passes redirect_uri and keeps no cookies, the web flow
    // never passes it, so the state nonce is only enforced for the web flow
    if (
      !process.env.NOT_SECURED &&
      !redirectUri &&
      (!state || state !== stateCookie)
    ) {
      throw new Error('Invalid state');
    }

    const providerInstance = this._providerManager.getProvider(provider);
    const token = await providerInstance.getToken(code, redirectUri);
    const user = await providerInstance.getUser(token);
    if (!user) {
      throw new Error('Invalid user');
    }
    const checkExists = await this._userService.getUserByProvider(
      user.id,
      provider as Provider
    );
    if (checkExists) {
      // MASTERCONF: every sign-in joins the workspace of the user's MasterConf organization, which becomes the active one.
      const masterconfOrgId = await this.joinMasterconfOrganization(
        checkExists.id,
        user.organizationRef
      );
      // Existing user signing in via OAuth while holding a valid team invite.
      // This path bypasses routeAuth, so join the inviting org here too (OAuth
      // accounts are always activated, so there is no activation gate to clear).
      const addedOrg =
        addToOrg && typeof addToOrg !== 'boolean'
          ? await this._organizationService.addUserToOrg(
              checkExists.id,
              addToOrg.id,
              addToOrg.orgId,
              addToOrg.role
            )
          : false;
      return {
        jwt: await this.jwt(checkExists),
        addedOrg:
          addedOrg ||
          (masterconfOrgId ? { organizationId: masterconfOrgId } : false), // MASTERCONF
      };
    }

    // MASTERCONF: a first MasterConf sign-in creates the account at once, its company named after the user's
    // organization: the company form is never shown. Without an organization claim, Postiz's own form stays.
    if (provider === Provider.GENERIC && user.company) {
      const created = await this.loginOrRegisterProvider(
        Provider.GENERIC,
        { providerToken: token } as CreateOrgUserDto,
        '',
        ''
      );
      const addedOrg =
        addToOrg && typeof addToOrg !== 'boolean'
          ? await this._organizationService.addUserToOrg(
              created.id,
              addToOrg.id,
              addToOrg.orgId,
              addToOrg.role
            )
          : false;
      return { jwt: await this.jwt(created), addedOrg };
    }

    return { token };
  }

  // MASTERCONF: one Postiz workspace per MasterConf organization (Keycloak claim organization_ref), shared by its members.
  // The workspace that holds the organization is joined; when none does yet, the oldest workspace the user created takes
  // it (the one Postiz made at their first sign-in). Never throws: a failure leaves the user's workspaces as they were.
  // Returns the workspace's id, or nothing when the user has none for their organization.
  private async joinMasterconfOrganization(
    userId: string,
    masterconfRef?: string
  ): Promise<string | undefined> {
    if (!masterconfRef) {
      return undefined;
    }
    try {
      const shared = await this._organizationService.getOrgByMasterconfRef(
        masterconfRef
      );
      if (shared) {
        await this._organizationService.addMasterconfMember(userId, shared.id);
        return shared.id;
      }
      const own = await this._organizationService.getOwnOrgWithoutMasterconfRef(
        userId
      );
      if (
        own &&
        (await this._organizationService.setMasterconfRef(
          own.id,
          masterconfRef
        ))
      ) {
        return own.id;
      }
    } catch (err) {
      // another sign-in of the same organization tied a workspace at the same time: join that one below
    }
    try {
      const shared = await this._organizationService.getOrgByMasterconfRef(
        masterconfRef
      );
      if (shared) {
        await this._organizationService.addMasterconfMember(userId, shared.id);
        return shared.id;
      }
    } catch (err) {
      Logger.warn('MasterConf workspace not joined', 'AuthService');
    }
    return undefined;
  }

  // MASTERCONF: a first MasterConf sign-in whose organization has its workspace creates the user in it (no workspace of
  // their own). Returns nothing when the organization has no workspace yet: Postiz then creates one for it.
  private async createInMasterconfOrganization(
    provider: Provider,
    providerUser: { email: string; id: string; organizationRef?: string },
    ip: string,
    userAgent: string
  ) {
    if (provider !== Provider.GENERIC || !providerUser.organizationRef) {
      return undefined;
    }
    const shared = await this._organizationService.getOrgByMasterconfRef(
      providerUser.organizationRef
    );
    if (!shared) {
      return undefined;
    }
    return this._organizationService.createUserInOrg(shared.id, {
      email: providerUser.email,
      providerId: providerUser.id,
      ip,
      agent: userAgent,
    });
  }

  private async jwt(user: User) {
    if (user.password) {
      delete user.password;
    }
    return AuthChecker.signJWT(user);
  }
}
