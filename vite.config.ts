import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, type Plugin } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";

function devApiPlugin(): Plugin {
  return {
    name: "dev-api-server",
    configureServer(server) {
      server.middlewares.use(async (req: any, res: any, next: any) => {
        if (!req.url) return next();

        // Prevent React Router from throwing route mismatch errors for Service Worker in dev
        if (req.url === "/sw.js" || req.url.startsWith("/sw.js")) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/javascript");
          res.end("// Service worker not active in dev mode");
          return;
        }

        const pathname = req.url.split("?")[0];
        if (
          req.url.startsWith("/api/auth") ||
          req.url.startsWith("/api/trpc") ||
          pathname === "/mcp" ||
          pathname.startsWith("/.well-known/oauth-") ||
          pathname.startsWith("/.well-known/openid-configuration")
        ) {
          try {
            const { auth } = await server.ssrLoadModule(
              "./app/utils/auth/server.server.ts",
            );
            const { appRouter } = await server.ssrLoadModule(
              "./app/server/main.ts",
            );
            const { createTRPCContext } = await server.ssrLoadModule(
              "./app/server/trpc.ts",
            );
            const { handleMcpRequest, handleProtectedResourceMetadata } =
              await server.ssrLoadModule("./app/server/mcp.ts");
            const {
              oauthProviderAuthServerMetadata,
              oauthProviderOpenIdConfigMetadata,
            } = await import("@better-auth/oauth-provider");
            const { fetchRequestHandler } = await import(
              "@trpc/server/adapters/fetch"
            );

            const protocol = req.socket?.encrypted ? "https" : "http";
            const host = req.headers.host || "localhost:5173";
            const fullUrl = new URL(req.url, `${protocol}://${host}`);

            const headers = new Headers();
            for (const [key, value] of Object.entries(req.headers)) {
              if (Array.isArray(value)) {
                for (const v of value) headers.append(key, v);
              } else if (value) {
                headers.set(key, value as string);
              }
            }

            let body: any = null;
            if (req.method !== "GET" && req.method !== "HEAD") {
              const buffers: Buffer[] = [];
              for await (const chunk of req) {
                buffers.push(Buffer.from(chunk));
              }
              body = Buffer.concat(buffers);
            }

            const webReq = new Request(fullUrl.toString(), {
              method: req.method,
              headers,
              body,
            });

            let webRes: Response;
            if (pathname === "/mcp") {
              webRes = await handleMcpRequest(webReq);
            } else if (
              pathname.startsWith("/.well-known/oauth-protected-resource")
            ) {
              webRes = await handleProtectedResourceMetadata(webReq);
            } else if (
              pathname.startsWith("/.well-known/oauth-authorization-server")
            ) {
              webRes = await oauthProviderAuthServerMetadata(auth)(webReq);
            } else if (
              pathname.startsWith("/.well-known/openid-configuration")
            ) {
              webRes = await oauthProviderOpenIdConfigMetadata(auth)(webReq);
            } else if (req.url.startsWith("/api/auth")) {
              webRes = await auth.handler(webReq);
            } else {
              webRes = await fetchRequestHandler({
                endpoint: "/api/trpc",
                req: webReq,
                router: appRouter,
                createContext: () =>
                  createTRPCContext({ headers: webReq.headers }),
              });
            }

            if (pathname === "/mcp" || pathname.startsWith("/.well-known/")) {
              res.setHeader("Access-Control-Allow-Origin", "*");
              res.setHeader(
                "Access-Control-Allow-Methods",
                "GET, POST, DELETE, OPTIONS",
              );
              res.setHeader(
                "Access-Control-Allow-Headers",
                "Authorization, Content-Type, Accept, Mcp-Session-Id, Last-Event-ID",
              );
              res.setHeader(
                "Access-Control-Expose-Headers",
                "WWW-Authenticate, Mcp-Session-Id",
              );
            }

            res.statusCode = webRes.status;
            webRes.headers.forEach((val: string, key: string) => {
              res.setHeader(key, val);
            });

            const responseBuffer = await webRes.arrayBuffer();
            res.end(Buffer.from(responseBuffer));
            return;
          } catch (err) {
            console.error("API Dev Error:", err);
            res.statusCode = 500;
            res.end("Internal API Error");
            return;
          }
        }
        next();
      });
    },
  };
}

function htmlEnvPlugin(): Plugin {
  return {
    name: "html-env-transform",
    transformIndexHtml(html) {
      const rawEditable = process.env.UI_KLEUR_BEWERKBAAR;
      let isEditable = true;
      if (rawEditable !== undefined) {
        const lower = rawEditable.trim().toLowerCase();
        isEditable = lower !== "false" && lower !== "0" && lower !== "no";
      }
      const envObj = {
        UI_KLEUR: process.env.UI_KLEUR || "023824",
        UI_KLEUR_BEWERKBAAR: isEditable,
      };
      const script = `<script id="__LIBRELEARN_ENV__">window.ENV = ${JSON.stringify(envObj)};</script>`;
      if (html.includes('id="__LIBRELEARN_ENV__"')) {
        return html.replace(
          /<script id="__LIBRELEARN_ENV__">.*?<\/script>/,
          script,
        );
      }
      return html.replace("</head>", `${script}</head>`);
    },
  };
}

export default defineConfig({
  server: {
    allowedHosts: [".shopthelook.nl"],
  },
  define: {
    "import.meta.env.UI_KLEUR": JSON.stringify(
      process.env.UI_KLEUR || "023824",
    ),
    "import.meta.env.UI_KLEUR_BEWERKBAAR": JSON.stringify(
      process.env.UI_KLEUR_BEWERKBAAR !== undefined
        ? process.env.UI_KLEUR_BEWERKBAAR
        : "true",
    ),
  },
  optimizeDeps: {
    exclude: ["fsevents", "lightningcss"],
  },
  ssr: {
    noExternal: ["beercss", "@siemsiem/beerreact"],
  },
  plugins: [htmlEnvPlugin(), devApiPlugin(), reactRouter(), tsconfigPaths()],
});
