import { hashAdminPassword, PASSWORD_HASH_PREFIX } from "../src/lib/auth";

/**
 * Membuat hash password admin untuk variabel lingkungan ADMIN_PASSWORD_HASH.
 * Pemakaian: npm run admin:hash -- "password-rahasia"
 */
async function main() {
  const password = process.argv.slice(2).join(" ").trim();
  if (!password) {
    console.error(
      `Pemakaian: npm run admin:hash -- "password-baru"\nLalu simpan hasilnya di variabel lingkungan ADMIN_PASSWORD_HASH (format ${PASSWORD_HASH_PREFIX}$...).`
    );
    process.exitCode = 1;
    return;
  }

  const hash = await hashAdminPassword(password);
  console.log(hash);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
