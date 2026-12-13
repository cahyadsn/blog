import { NextResponse } from "next/server";
import { validateAdminCredentials, generateSessionToken, ADMIN_COOKIE_NAME } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";

/** Maksimal percobaan login per IP dalam satu jendela waktu. */
const LOGIN_RATE_LIMIT = 10;
/** Jendela waktu rate limit login: 15 menit. */
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;

function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) return firstIp;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

export async function POST(req: Request) {
  try {
    // Batasi percobaan login untuk mencegah tebakan password berulang (brute force).
    const clientIp = getClientIp(req);
    const rateLimit = checkRateLimit(
      `admin-login:${clientIp}`,
      LOGIN_RATE_LIMIT,
      LOGIN_RATE_WINDOW_MS
    );

    if (!rateLimit.success) {
      const retryAfter = rateLimit.retryAfter ?? 60;
      return NextResponse.json(
        {
          success: false,
          error:
            "Terlalu banyak percobaan login. Silakan coba lagi beberapa saat lagi.",
          retryAfter,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfter),
          },
        }
      );
    }

    const body = await req.json();
    const { username, password } = body;

    if (!(await validateAdminCredentials(username, password))) {
      return NextResponse.json(
        { success: false, error: "Username atau password salah." },
        { status: 401 }
      );
    }

    const token = await generateSessionToken(username);

    const response = NextResponse.json({
      success: true,
      message: "Login berhasil.",
    });

    response.cookies.set({
      name: ADMIN_COOKIE_NAME,
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60, // 7 hari
    });

    return response;
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Terjadi kesalahan saat login";
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}
