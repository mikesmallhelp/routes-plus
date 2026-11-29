import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: process.env.PRISMA_DATABASE_URL ?? "postgresql://localhost:5432/routes_plus",
  },
});
