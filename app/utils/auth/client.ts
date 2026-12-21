import { createAuthClient } from "better-auth/client";
import { adminClient } from "better-auth/client/plugins";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";

export const authClient = createAuthClient({
  plugins: [adminClient(), oauthProviderClient()],
});
