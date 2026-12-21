import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { oauthProviderResourceClient } from "@better-auth/oauth-provider/resource-client";
import { z } from "zod";
import { appRouter } from "~/server/main";
import { createCallerFactory } from "~/server/trpc";
import {
  APP_BASE,
  MCP_RESOURCE_URL,
  OAUTH_ISSUER_URL,
} from "~/utils/auth/server.server";
import { FLAGS, FLAG_DEFAULTS } from "~/utils/flags";
import { isFlagEnabled } from "~/utils/flags.server";
import { prisma } from "~/utils/prisma";

const createCaller = createCallerFactory(appRouter);

const USER_PREFIXES = ["learn."];
const ADMIN_PREFIXES = ["admin.", "flags."];
const ADMIN_PROCEDURES = new Set([
  "user.getConfig",
  "user.setConfig",
  "user.adminLog",
]);
const EXCLUDED_PROCEDURES = new Set(["admin.nukeNotYetUsedDBTables"]);

function isAllowedProcedure(path: string, isAdmin: boolean): boolean {
  if (EXCLUDED_PROCEDURES.has(path)) return false;
  if (USER_PREFIXES.some((p) => path.startsWith(p))) return true;
  if (!isAdmin) return false;
  return (
    ADMIN_PREFIXES.some((p) => path.startsWith(p)) || ADMIN_PROCEDURES.has(path)
  );
}

function datesToStrings(schema: z.ZodType): z.ZodType {
  if (schema instanceof z.ZodDate) {
    return z.string().describe("ISO 8601 date string");
  }
  if (schema instanceof z.ZodOptional) {
    return datesToStrings(schema.unwrap() as z.ZodType).optional();
  }
  if (schema instanceof z.ZodNullable) {
    return datesToStrings(schema.unwrap() as z.ZodType).nullable();
  }
  if (schema instanceof z.ZodDefault) {
    return datesToStrings(schema.unwrap() as z.ZodType).default(
      (schema as unknown as { _zod: { def: { defaultValue: unknown } } })._zod
        .def.defaultValue,
    );
  }
  if (schema instanceof z.ZodArray) {
    return z.array(datesToStrings(schema.element as z.ZodType));
  }
  if (schema instanceof z.ZodObject) {
    const shape: Record<string, z.ZodType> = {};
    for (const [k, v] of Object.entries(schema.shape)) {
      shape[k] = datesToStrings(v as z.ZodType);
    }
    return z.object(shape);
  }
  return schema;
}

/**
 * MCP requires tool inputSchema to be a JSON object and cannot serialize z.date().
 * Converts dates to ISO strings, wraps primitive inputs as `{ input }`, and unwraps optional objects.
 */
function buildToolSchema(rawInput: z.ZodType | undefined): {
  schema: z.ZodObject<z.ZodRawShape>;
  unpack: (parsed: Record<string, unknown>) => unknown;
} {
  if (!rawInput) {
    return { schema: z.object({}), unpack: () => undefined };
  }
  const safeInput = datesToStrings(rawInput);
  if (safeInput instanceof z.ZodObject) {
    return {
      schema: safeInput as z.ZodObject<z.ZodRawShape>,
      unpack: (p) => p,
    };
  }
  if (safeInput instanceof z.ZodOptional) {
    const inner = safeInput.unwrap();
    if (inner instanceof z.ZodObject) {
      return {
        schema: inner.partial() as z.ZodObject<z.ZodRawShape>,
        unpack: (p) => (Object.keys(p).length === 0 ? undefined : p),
      };
    }
    return {
      schema: z.object({ input: safeInput }),
      unpack: (p) => p.input,
    };
  }
  return {
    schema: z.object({ input: safeInput }),
    unpack: (p) => p.input,
  };
}

function callProcedure(caller: Record<string, any>, path: string, input: unknown) {
  const parts = path.split(".");
  let target: any = caller;
  for (const part of parts) {
    target = target?.[part];
  }
  return input === undefined ? target() : target(input);
}

function buildMcpServer(user: {
  id: string;
  name: string;
  email: string;
  role: string | null;
}) {
  const server = new McpServer({
    name: "librelearn",
    version: "1.0.0",
  });
  const caller = createCaller({
    prisma,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role ?? undefined,
    },
  } as unknown as Parameters<typeof createCaller>[0]) as Record<string, any>;

  const registerTool = server.registerTool.bind(server) as (
    name: string,
    cfg: { description: string; inputSchema: unknown },
    cb: (args: Record<string, unknown>) => Promise<{
      isError?: boolean;
      content: Array<{ type: "text"; text: string }>;
    }>,
  ) => unknown;

  const isAdmin = user.role === "admin";
  const procedures = appRouter._def.procedures as Record<string, any>;

  for (const [path, proc] of Object.entries(procedures)) {
    if (!isAllowedProcedure(path, isAdmin)) continue;
    const def = proc?._def;
    if (def?.type !== "query" && def?.type !== "mutation") continue;

    const rawInput: z.ZodType | undefined = def.inputs?.[0];
    const { schema, unpack } = buildToolSchema(rawInput);
    const toolName = path.replaceAll(".", "_");
    const description = `tRPC ${def.type}: ${path}`;

    registerTool(toolName, { description, inputSchema: schema }, async (args) => {
      try {
        const parsed = schema.parse(args);
        const result = await callProcedure(caller, path, unpack(parsed));
        return {
          content: [
            { type: "text", text: JSON.stringify(result ?? null, null, 2) },
          ],
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: err instanceof Error ? err.message : String(err),
            },
          ],
        };
      }
    });
  }

  return server;
}

const resourceClient = oauthProviderResourceClient().getActions();

async function authedMcpHandler(req: Request): Promise<Response> {
  let jwt: Awaited<ReturnType<typeof resourceClient.verifyAccessTokenRequest>>;
  try {
    jwt = await resourceClient.verifyAccessTokenRequest(req, {
      jwksUrl: `${APP_BASE}/api/auth/jwks`,
      verifyOptions: {
        issuer: OAUTH_ISSUER_URL,
        audience: MCP_RESOURCE_URL,
      },
    });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "statusCode" in err &&
      typeof err.statusCode === "number"
    ) {
      const headers = "headers" in err ? (err.headers as HeadersInit) : undefined;
      const body = "body" in err ? err.body : { error: "unauthorized" };
      return Response.json(body, { status: err.statusCode, headers });
    }
    throw err;
  }

  const userId = typeof jwt.sub === "string" ? jwt.sub : undefined;
  if (!userId) {
    return new Response("Invalid token subject", { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, banned: true },
  });
  if (!user) {
    return new Response("User not found", { status: 401 });
  }
  if (user.banned && user.role !== "admin") {
    return new Response("User is banned", { status: 403 });
  }

  const mcpEnabledForUser = await isFlagEnabled(prisma, FLAGS.MCP, user.id);
  if (!mcpEnabledForUser) {
    return new Response("MCP is not enabled for this user", { status: 403 });
  }

  const server = buildMcpServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await server.close();
  }
}

async function isMcpAvailable(): Promise<boolean> {
  const flag = await prisma.flag.findUnique({
    where: { id: FLAGS.MCP },
    select: { closed: true, closedTo: true },
  });
  if (!flag) return FLAG_DEFAULTS[FLAGS.MCP];
  return !(flag.closed && !flag.closedTo);
}

export async function handleMcpRequest(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }
  if (!(await isMcpAvailable())) {
    return new Response("MCP is disabled", { status: 404 });
  }
  return authedMcpHandler(req);
}

export async function handleProtectedResourceMetadata(): Promise<Response> {
  if (!(await isMcpAvailable())) {
    return new Response("Not found", { status: 404 });
  }
  return Response.json({
    resource: MCP_RESOURCE_URL,
    authorization_servers: [OAUTH_ISSUER_URL],
    jwks_uri: `${APP_BASE}/api/auth/jwks`,
    scopes_supported: ["openid", "profile", "email", "offline_access"],
    bearer_methods_supported: ["header"],
  });
}

export { buildMcpServer };
