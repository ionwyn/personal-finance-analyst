import { PrismaAdapter } from "@next-auth/prisma-adapter";
import type { NextAuthOptions } from "next-auth";
import type { Adapter, AdapterAccount } from "next-auth/adapters";
import GitHubProvider from "next-auth/providers/github";

import { getAccessRole, getHouseholdEmails, normalizeEmail } from "@/lib/access/access";
import { logger, safeError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { getUserTenant } from "@/lib/tenant";

const githubClientId = process.env.GITHUB_ID;
const githubClientSecret = process.env.GITHUB_SECRET;

/**
 * The address on this GitHub account that may sign in, preferring the one given.
 * Only addresses GitHub has verified count. The provider's own profile can carry an
 * unverified one, which would let anyone claim an invited address they don't own.
 */
async function getAllowedGithubEmail(input: {
  preferred?: string | null;
  accessToken?: string;
}): Promise<string | null> {
  if (!input.accessToken) return null;

  const response = await fetch("https://api.github.com/user/emails", {
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      Accept: "application/vnd.github+json",
    },
  });

  if (!response.ok) {
    logger.error({ status: response.status }, "sign-in refused: couldn't read GitHub emails");
    return null;
  }

  const emails = (await response.json()) as Array<{ email?: string; verified?: boolean }>;
  const verified = emails.flatMap(({ email, verified }) => (email && verified ? [email] : []));
  const preferred = input.preferred ? normalizeEmail(input.preferred) : null;
  const isPreferred = (email: string) => normalizeEmail(email) === preferred;

  for (const email of [
    ...verified.filter(isPreferred),
    ...verified.filter((email) => !isPreferred(email)),
  ]) {
    if (await getAccessRole(email)) return email;
  }
  return null;
}

/**
 * GitHub's token is needed once, inside `signIn`, to read verified emails. The
 * default adapter would then keep it in the database in plain text for good, so
 * only the fields that identify the account are stored.
 */
function adapterWithoutProviderTokens(): Adapter {
  const base = PrismaAdapter(prisma) as Adapter;
  return {
    ...base,
    linkAccount: (account: AdapterAccount) =>
      base.linkAccount!({
        userId: account.userId,
        type: account.type,
        provider: account.provider,
        providerAccountId: account.providerAccountId,
        scope: account.scope,
      } as AdapterAccount),
  };
}

export const authOptions: NextAuthOptions = {
  adapter: adapterWithoutProviderTokens(),
  session: {
    strategy: "database",
  },
  providers:
    githubClientId && githubClientSecret
      ? [
          GitHubProvider({
            clientId: githubClientId,
            clientSecret: githubClientSecret,
            authorization: {
              params: {
                scope: "read:user user:email",
              },
            },
          }),
        ]
      : [],
  callbacks: {
    async signIn({ user, account }) {
      // An empty allowlist must mean "nobody", not "any GitHub account".
      if (getHouseholdEmails().length === 0) {
        logger.error("sign-in refused: ADMIN_EMAILS is empty");
        return "/signin?error=no-allowlist";
      }

      const allowedEmail = await getAllowedGithubEmail({
        preferred: user.email,
        accessToken: account?.access_token,
      });
      if (!allowedEmail) return false;

      // Access follows the stored address. For someone who has signed in before,
      // `user` is their saved record, and that address may no longer be the allowed
      // one. For a new person no record has this id yet, so nothing is updated.
      if (user.email !== allowedEmail) {
        try {
          await prisma.user.updateMany({ where: { id: user.id }, data: { email: allowedEmail } });
        } catch (error) {
          logger.error(
            { error: safeError(error) },
            "sign-in refused: email belongs to another user"
          );
          return false;
        }
      }
      user.email = allowedEmail;
      return true;
    },
    async session({ session, user }) {
      if (!session.user) return session;

      // Checked on every request, so taking someone's access away works at once.
      const role = await getAccessRole(user.email);
      if (!role) return { ...session, user: undefined };

      const tenant = await getUserTenant(user.id);
      session.user.id = user.id;
      session.user.role = role;
      session.user.tenantId = tenant?.id;
      session.user.tenantSlug = tenant?.slug;
      return session;
    },
  },
  events: {
    async createUser({ user }) {
      await getUserTenant(user.id);
    },
  },
  pages: {
    signIn: "/signin",
  },
};
