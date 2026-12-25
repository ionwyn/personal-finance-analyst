import "next-auth";

import type { AccessRole } from "@/lib/access/permissions";

declare module "next-auth" {
  interface Session {
    user?: {
      id: string;
      role: AccessRole;
      tenantId?: string;
      tenantSlug?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }
}
