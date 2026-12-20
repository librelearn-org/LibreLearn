import { createTRPCRouter } from "./trpc";
import { greetingRouter as userRouter } from "./routers/greeting";
import { learnRouting } from "./routers/learn";
import { adminRouter } from "./routers/admin";
import { studyRouting } from "./routers/study";
import { flagsRouter } from "./routers/flags";

export const appRouter = createTRPCRouter({
  user: userRouter,
  learn: learnRouting,
  admin: adminRouter,
  study: studyRouting,
  flags: flagsRouter,
});

export type AppRouter = typeof appRouter;
