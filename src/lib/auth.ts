import { cookies } from "next/headers";

export const ADMIN_COOKIE_NAME = "admin_session";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
// `next build` juga berjalan dengan NODE_ENV=production, tetapi belum melayani request.
const IS_BUILD_PHASE = process.env.NEXT_PHASE === "phase-production-build";

/**
 * Membaca konfigurasi admin. Di production, aplikasi gagal saat startup jika
 * ADMIN_PASSWORD atau ADMIN_SESSION_SECRET tidak diisi, sehingga kredensial
 * default yang diketahui publik tidak pernah dipakai.
 */
function readAdminConfig(): {
  username: string;
  password: string;
  sessionSecret: string;
} {
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD;
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;

  if (IS_PRODUCTION && !IS_BUILD_PHASE) {
    const missing: string[] = [];
    if (!password) missing.push("ADMIN_PASSWORD");
    if (!sessionSecret) missing.push("ADMIN_SESSION_SECRET");

    if (missing.length > 0) {
      throw new Error(
        `Konfigurasi admin tidak lengkap: variabel lingkungan ${missing.join(
          " dan "
        )} wajib diisi di mode production. Aplikasi dihentikan untuk mencegah penggunaan kredensial default.`
      );
    }
  }

  return {
    username,
    // Fallback hanya dipakai di luar production (development/test)
    password: password || "admin123",
    sessionSecret: sessionSecret || "antigravity-admin-session-secret-key",
  };
}

const ADMIN_CONFIG = readAdminConfig();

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
 * Verifikasi kredensial username dan password admin
 */
export function validateAdminCredentials(username?: string, password?: string): boolean {
  if (!username || !password) return false;
  return username === ADMIN_CONFIG.username && password === ADMIN_CONFIG.password;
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

