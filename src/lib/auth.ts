import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "admin_session";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
// `next build` juga berjalan dengan NODE_ENV=production, tetapi belum melayani request.
const IS_BUILD_PHASE = process.env.NEXT_PHASE === "phase-production-build";

/** Jumlah iterasi PBKDF2-SHA256 untuk hash password admin. */
const PBKDF2_ITERATIONS = 210_000;
/** Panjang salt acak (byte) untuk hash password admin. */
const PBKDF2_SALT_BYTES = 16;
/** Awalan format hash password admin yang disimpan di variabel lingkungan. */
export const PASSWORD_HASH_PREFIX = "pbkdf2-sha256";

/** Mengubah byte menjadi string base64. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa !== "undefined") return btoa(binary);
  return Buffer.from(bytes).toString("base64");
}

/** Mengubah string base64 menjadi byte. */
function base64ToBytes(value: string): Uint8Array {
  if (typeof atob !== "undefined") {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(value, "base64"));
}

/** Menurunkan kunci PBKDF2-SHA256 dari password dan salt. */
async function derivePasswordKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: salt as unknown as BufferSource, iterations, hash: "SHA-256" },
    key,
    256
  );
  return new Uint8Array(bits);
}

/**
 * Membuat hash password admin dalam format `pbkdf2-sha256$iterasi$salt$hash`.
 * Simpan nilai ini di variabel lingkungan ADMIN_PASSWORD_HASH.
 */
export async function hashAdminPassword(
  password: string,
  iterations: number = PBKDF2_ITERATIONS
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(PBKDF2_SALT_BYTES));
  const derived = await derivePasswordKey(password, salt, iterations);
  return `${PASSWORD_HASH_PREFIX}$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
}

/** Membandingkan dua string dengan waktu yang konstan. */
function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Memeriksa password terhadap hash tersimpan. Mengembalikan false jika format
 * hash tidak dikenali.
 */
async function verifyPasswordHash(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) return false;
  const iterations = parseInt(parts[1], 10);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;

  try {
    const salt = base64ToBytes(parts[2]);
    const expected = parts[3];
    const derived = await derivePasswordKey(password, salt, iterations);
    return constantTimeEqual(bytesToBase64(derived), expected);
  } catch {
    return false;
  }
}

/**
 * Membaca konfigurasi admin. Di production, aplikasi gagal saat startup jika
 * ADMIN_PASSWORD_HASH (atau ADMIN_PASSWORD lama) atau ADMIN_SESSION_SECRET
 * tidak diisi, sehingga kredensial default yang diketahui publik tidak pernah
 * dipakai.
 */
function readAdminConfig(): {
  username: string;
  passwordHash: string | null;
  plainPassword: string | null;
  sessionSecret: string;
} {
  const username = process.env.ADMIN_USERNAME || "admin";
  const passwordHash = process.env.ADMIN_PASSWORD_HASH?.trim() || null;
  const password = process.env.ADMIN_PASSWORD?.trim() || null;
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;

  if (IS_PRODUCTION && !IS_BUILD_PHASE) {
    const missing: string[] = [];
    if (!passwordHash && !password) missing.push("ADMIN_PASSWORD_HASH");
    if (!sessionSecret) missing.push("ADMIN_SESSION_SECRET");

    if (missing.length > 0) {
      throw new Error(
        `Konfigurasi admin tidak lengkap: variabel lingkungan ${missing.join(
          " dan "
        )} wajib diisi di mode production. Aplikasi dihentikan untuk mencegah penggunaan kredensial default.`
      );
    }
  }

  if (passwordHash && !passwordHash.startsWith(`${PASSWORD_HASH_PREFIX}$`)) {
    throw new Error(
      `ADMIN_PASSWORD_HASH tidak valid. Format yang benar: ${PASSWORD_HASH_PREFIX}$iterasi$salt$hash.`
    );
  }

  return {
    username,
    passwordHash,
    // Password polos hanya dipakai untuk kompatibilitas; nilainya di-hash di memori.
    plainPassword: password,
    sessionSecret: sessionSecret || "antigravity-admin-session-secret-key",
  };
}

const ADMIN_CONFIG = readAdminConfig();

/** Cache hash password agar password polos hanya di-hash satu kali. */
let cachedPasswordHash: Promise<string> | null = null;

/** Mengambil hash password admin yang dipakai untuk verifikasi login. */
function getAdminPasswordHash(): Promise<string> {
  if (!cachedPasswordHash) {
    cachedPasswordHash = ADMIN_CONFIG.passwordHash
      ? Promise.resolve(ADMIN_CONFIG.passwordHash)
      : hashAdminPassword(
          // Fallback hanya dipakai di luar production (development/test)
          ADMIN_CONFIG.plainPassword || "admin123"
        );
  }
  return cachedPasswordHash;
}

/**
 * Membuat tanda tangan HMAC-SHA256 menggunakan standar Web Crypto API
 * (kompatibel penuh dengan Edge Runtime dan Node.js).
 */
async function createSignature(data: string): Promise<string> {
  const enc = new TextEncoder();
  const keyData = enc.encode(ADMIN_CONFIG.sessionSecret);
  const msgData = enc.encode(data);
  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, msgData);
  const hashArray = Array.from(new Uint8Array(signature));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Memeriksa password admin dengan membandingkan hash, bukan teks polos.
 */
export async function verifyAdminPassword(password?: string): Promise<boolean> {
  if (!password) return false;
  const storedHash = await getAdminPasswordHash();
  return verifyPasswordHash(password, storedHash);
}

/**
 * Verifikasi kredensial username dan password admin
 */
export async function validateAdminCredentials(
  username?: string,
  password?: string
): Promise<boolean> {
  if (!username || !password) return false;
  // Kedua pemeriksaan selalu dijalankan agar waktu respons tidak membocorkan
  // bagian mana yang salah.
  const [usernameOk, passwordOk] = await Promise.all([
    Promise.resolve(constantTimeEqual(username, ADMIN_CONFIG.username)),
    verifyAdminPassword(password),
  ]);
  return usernameOk && passwordOk;
}

/**
 * Membuat session token yang ditandatangani HMAC
 */
export async function generateSessionToken(username: string): Promise<string> {
  const timestamp = Date.now();
  const payload = `${username}:${timestamp}`;
  const sig = await createSignature(payload);
  const raw = `${payload}:${sig}`;
  if (typeof btoa !== "undefined") {
    return btoa(raw);
  }
  return Buffer.from(raw).toString("base64");
}

/**
 * Memverifikasi validitas session token (kadaluarsa setelah 7 hari)
 */
export async function verifySessionToken(token?: string | null): Promise<boolean> {
  if (!token) return false;
  try {
    const decoded = typeof atob !== "undefined" ? atob(token) : Buffer.from(token, "base64").toString("utf-8");
    const [username, timestampStr, sig] = decoded.split(":");
    if (!username || !timestampStr || !sig) return false;

    const timestamp = parseInt(timestampStr, 10);
    const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 hari
    if (Date.now() - timestamp > maxAge) return false;

    const expectedSig = await createSignature(`${username}:${timestampStr}`);
    return sig === expectedSig;
  } catch {
    return false;
  }
}

/**
 * Memeriksa apakah session admin saat ini valid dari cookies (Server Component / Action)
 */
export async function isAuthenticatedAdmin(): Promise<boolean> {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(ADMIN_COOKIE_NAME);
  return verifySessionToken(sessionCookie?.value);
}

/**
 * Memeriksa apakah session admin saat ini valid dari cookies atau header request (Route Handler)
 */
export async function verifyAdminRequest(req: Request): Promise<boolean> {
  try {
    const isAuth = await isAuthenticatedAdmin();
    if (isAuth) return true;
  } catch {
    // Luar request context Server Component
  }

  try {
    const cookieHeader = req.headers.get("cookie");
    if (cookieHeader) {
      const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${ADMIN_COOKIE_NAME}=([^;]+)`));
      if (match && match[1]) {
        return await verifySessionToken(decodeURIComponent(match[1]));
      }
    }
  } catch {
    // Abaikan error cookie parsing
  }

  return false;
}

