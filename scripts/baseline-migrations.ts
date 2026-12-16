import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const INITIAL_MIGRATION = "20261216000000_init";

async function main() {
  const prisma = new PrismaClient();

  try {
    const rows = await prisma.$queryRaw<
      Array<{ migrations_table: string | null; post_table: string | null }>
    >`
      SELECT
        to_regclass('public."_prisma_migrations"')::text AS migrations_table,
        to_regclass('public."Post"')::text AS post_table
    `;
    const { migrations_table, post_table } = rows[0];

    if (!migrations_table && post_table) {
      console.log(
        "Database lama terdeteksi tanpa riwayat migrasi. Menandai migrasi awal sebagai sudah diterapkan..."
      );

      const require = createRequire(import.meta.url);
      const prismaCli = require.resolve("prisma/build/index.js");

      execFileSync(
        process.execPath,
        [prismaCli, "migrate", "resolve", "--applied", INITIAL_MIGRATION],
        { stdio: "inherit", env: process.env }
      );
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
