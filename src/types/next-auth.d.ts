import "next-auth";

import type { SessionUser } from "@/lib/session";

declare module "next-auth" {
  interface Session {
    user?: SessionUser;
  }
}
