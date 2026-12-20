import { prefix, route, type RouteConfig } from "@react-router/dev/routes";

export default [
  route("/", "routes/_index.tsx"),

  route("/app", "routes/app/layout.tsx", [
    route("", "routes/app/home.tsx"),
    route("profile", "routes/app/profile.tsx"),
    ...prefix("lists", [
      route("mylists", "routes/app/lists/mylists.tsx"),
      route("edit/:listId", "routes/app/lists/new.tsx"),
      route(":listId", "routes/app/lists/view.tsx"),
    ]),

    ...prefix("learn", [
      route("new/:listId", "routes/app/learn/newSession.tsx"),
      route(":sessionId", "routes/app/learn/learn.tsx")
    ])
  ]),

  route("/admin", "routes/admin/layout.tsx", [
    route("", "routes/admin/home.tsx"),
    route("ulist", "routes/admin/gebruikerslijst.tsx"),
    route("stats", "routes/admin/stats.tsx"),
    route("flags", "routes/admin/flags.tsx"),
    route("flags/:flagId", "routes/admin/flagDetail.tsx"),
  ]),

  ...prefix("auth", [
    route("login", "routes/auth/login.tsx"),
    route("consent", "routes/auth/consent.tsx"),
  ]),
] satisfies RouteConfig;
