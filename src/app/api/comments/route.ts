import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { CommentSchema } from "@/lib/validations";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

/** Maksimal komentar per IP dalam satu jendela waktu. */
const COMMENT_RATE_LIMIT = 5;
/** Jendela waktu rate limit komentar: 10 menit. */
const COMMENT_RATE_WINDOW_MS = 10 * 60 * 1000;

export async function POST(req: Request) {
  try {
    // Batasi kiriman komentar per IP untuk mencegah spam berulang.
    const clientIp = getClientIp(req);
    const rateLimit = checkRateLimit(
      `comment:${clientIp}`,
      COMMENT_RATE_LIMIT,
      COMMENT_RATE_WINDOW_MS
    );

    if (!rateLimit.success) {
      const retryAfter = rateLimit.retryAfter ?? 60;
      return NextResponse.json(
        {
          success: false,
          error: "Terlalu banyak komentar. Silakan coba lagi beberapa saat lagi.",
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
    const validatedData = CommentSchema.parse(body);

    // Heuristik sederhana pendeteksi spam dasar
    const spamKeywords = ["casino", "slot", "viagra", "crypto giveaway", "free money", "http://spam"];
    const isSpam = spamKeywords.some((keyword) =>
      validatedData.content.toLowerCase().includes(keyword)
    );

    const comment = await db.comment.create({
      data: {
        postId: validatedData.postId,
        authorName: validatedData.authorName,
        authorEmail: validatedData.authorEmail,
        content: validatedData.content,
        parentId: validatedData.parentId || null,
        // Komentar baru menunggu moderasi admin sebelum tampil di halaman artikel.
        status: isSpam ? "SPAM" : "PENDING",
        isAuthorReply: false,
      },
    });

    if (isSpam) {
      return NextResponse.json(
        { success: false, error: "Komentar terdeteksi sebagai spam dan diblokir." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        comment,
        message: "Komentar terkirim dan menunggu moderasi admin.",
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Gagal memproses komentar";
    return NextResponse.json({ success: false, error: errorMsg }, { status: 400 });
  }
}
