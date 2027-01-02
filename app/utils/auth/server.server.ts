import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "~/utils/prisma";
import { admin, genericOAuth, jwt } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";

export const APP_BASE = (
  process.env.APP_BASE || "http://localhost:5173"
).replace(/\/$/, "");
export const MCP_RESOURCE_URL = `${APP_BASE}/mcp`;
export const OAUTH_ISSUER_URL = `${APP_BASE}/api/auth`;
const OAUTH_SCOPES = ["openid", "profile", "email", "offline_access"];

const getFirstName = (name?: string | null) => {
  const firstName = name?.trim().split(/\s+/)[0];

  return firstName || undefined;
};

export const auth = betterAuth({
  appName: "Librelearn",
  secret: process.env.AUTH_SECRET,

  emailAndPassword: {
    enabled: process.env.NODE_ENV !== "production",
    requireEmailVerification: !!process.env.SMTP_HOST,
  },
  advanced: {
    database: {
      generateId: () => {
        return crypto.randomUUID();
      },
    },
  },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID || "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    },
  },
  user: {
    additionalFields: {
      theme: {
        type: "string",
        required: false,
        defaultValue: process.env.UI_KLEUR || "023824",
        input: true,
      },
    },
  },
  plugins: [
    genericOAuth({
      config: [
        ...(process.env.HACKCLUBAUTH_CLIENT_ID &&
          process.env.HACKCLUBAUTH_CLIENT_SECRET
          ? [
            {
              providerId: "Hackclub",
              discoveryUrl:
                "https://auth.hackclub.com/.well-known/openid-configuration",
              clientId: process.env.HACKCLUBAUTH_CLIENT_ID || "",
              clientSecret: process.env.HACKCLUBAUTH_CLIENT_SECRET || "",
              scopes: ["openid", "email", "profile"],
              mapProfileToUser: (profile: Record<string, any>) => ({
                name: getFirstName(
                  profile.name ?? profile.given_name ?? profile.family_name,
                ),
              }),
            },
          ]
          : [
            {
              providerId: "Hackclub",
              discoveryUrl:
                process.env.TESTING_AUTH || "http://localhost:8092/.well-known/openid-configuration",
              clientId: "",
              clientSecret: "",
              scopes: ["openid", "email", "profile"],
              mapProfileToUser: (profile: Record<string, any>) => ({
                name: getFirstName(
                  profile.name ?? profile.given_name ?? profile.family_name,
                ),
              }),
            },
          ]),
      ],
    }),
    admin(),
    jwt(),
    mcp({
      resource: MCP_RESOURCE_URL,
      loginPage: "/auth/login",
      consentPage: "/auth/consent",
      scopes: OAUTH_SCOPES,
      resources: [
        { identifier: APP_BASE, allowedScopes: OAUTH_SCOPES },
        { identifier: MCP_RESOURCE_URL, allowedScopes: OAUTH_SCOPES },
      ],
      resourceSeedMode: "merge",
      enforcePerClientResources: false,
      clientRegistrationDefaultResources: [APP_BASE, MCP_RESOURCE_URL],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
    }),
  ],
  trustedOrigins: [
    APP_BASE,
    "https://shopthelook.nl",
    "http://shopthelook.nl",
    "https://*.shopthelook.nl",
    "http://*.shopthelook.nl",
  ],
  baseURL: {
    allowedHosts: [
      "shopthelook.nl",
      "*.shopthelook.nl",
      "localhost:5173",
      "127.0.0.1:5173",
    ],
    fallback: APP_BASE,
  },
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
});
