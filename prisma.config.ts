import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Migrations take a session lock, which gets stuck on a connection pooler such as
    // Neon's. Use the direct address where there is one; Neon's Vercel integration
    // calls it DATABASE_URL_UNPOOLED. The app itself keeps using DATABASE_URL.
    url:
      process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL_UNPOOLED || env("DATABASE_URL"),
  },
});
