import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "@/app/api/comments/route";
import { db } from "@/lib/db";
import { resetRateLimit } from "@/lib/rate-limit";

// Mock database module for isolated route testing
vi.mock("@/lib/db", () => ({
  db: {
    comment: {
      create: vi.fn(),
    },
  },
}));

function makeRequest(overrides: Record<string, unknown> = {}) {
  return new Request("http://localhost:3000/api/comments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      postId: "post-1",
      authorName: "Budi Santoso",
      authorEmail: "budi@example.com",
      content: "Artikel yang sangat bermanfaat.",
      ...overrides,
    }),
  });
}

describe("Public Comments API (POST /api/comments)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRateLimit();
  });

  it("harus menyimpan komentar baru dengan status PENDING", async () => {
    vi.mocked(db.comment.create).mockResolvedValueOnce({
      id: "comment-1",
      postId: "post-1",
      authorName: "Budi Santoso",
      authorEmail: "budi@example.com",
      content: "Artikel yang sangat bermanfaat.",
      status: "PENDING",
      isAuthorReply: false,
      parentId: null,
      createdAt: new Date(),
    } as any);

    const res = await POST(makeRequest());
    const data = await res.json();

    expect(res.status).toBe(201);
    expect(data.success).toBe(true);
    expect(data.message).toContain("menunggu moderasi");
    expect(db.comment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "PENDING" }),
    });
  });

  it("harus membatasi kiriman komentar per IP setelah 5 permintaan (429)", async () => {
    vi.mocked(db.comment.create).mockResolvedValue({
      id: "comment-x",
      status: "PENDING",
    } as any);

    for (let i = 0; i < 5; i += 1) {
      const res = await POST(makeRequest());
      expect(res.status).toBe(201);
    }

    const blocked = await POST(makeRequest());
    const data = await blocked.json();

    expect(blocked.status).toBe(429);
    expect(data.success).toBe(false);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(db.comment.create).toHaveBeenCalledTimes(5);
  });
});
