/**
 * Daftar kata kunci spam yang dipakai bersama oleh POST /api/comments
 * dan agen balas komentar (scripts/reply-comments.ts).
 */
export const SPAM_KEYWORDS = [
  "casino",
  "slot",
  "viagra",
  "crypto giveaway",
  "free money",
  "http://spam",
] as const;

/** Mengembalikan true jika konten komentar mengandung salah satu kata kunci spam. */
export function isSpamContent(content: string): boolean {
  const lowerContent = content.toLowerCase();
  return SPAM_KEYWORDS.some((keyword) => lowerContent.includes(keyword));
}
