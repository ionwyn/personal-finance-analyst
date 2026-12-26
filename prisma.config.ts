import "dotenv/config";
import { defineConfig, env } from "prisma/config";

// Migrations hold a lock on one connection. Through a connection pooler the unlock can
// reach another one, and then the lock stays stuck and later builds fail. So they need
// the direct address, which on Neon is the pooled one without "-pooler".
const direct = (url: string) => url.replace(/-pooler(?=\.[^/@]*\.neon\.tech\b)/, "");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Neon's Vercel integration calls the direct address DATABASE_URL_UNPOOLED. The app
    // itself keeps using DATABASE_URL.
    url:
      process.env.DIRECT_DATABASE_URL ||
      process.env.DATABASE_URL_UNPOOLED ||
      direct(env("DATABASE_URL")),
  },
});
