import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  disconnect: vi.fn(),
}));

// Mock PrismaClient so the script runs without a database.
vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    comment = {
      findMany: mocks.findMany,
      update: mocks.update,
      create: mocks.create,
    };
    $disconnect = mocks.disconnect;
  },
}));

import { runCommentResponderAgent } from "../scripts/reply-comments";

describe("Comment Responder Agent (scripts/reply-comments.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  it("harus mengambil komentar PENDING, menandai spam sebagai SPAM, membalas komentar lain, dan membiarkan komentar induk tetap PENDING", async () => {
    const pendingSpam = {
      id: "comment-spam-1",
      postId: "post-1",
      authorName: "Spammer",
      content: "Daftar sekarang di slot casino online!",
      status: "PENDING",
      isAuthorReply: false,
      parentId: null,
      post: { id: "post-1", title: "Artikel Utama" },
    };
    const pendingQuestion = {
      id: "comment-question-1",
      postId: "post-2",
      authorName: "Budi Santoso",
      content: "Bagaimana cara memulai implementasi arsitektur ini?",
      status: "PENDING",
      isAuthorReply: false,
      parentId: null,
      post: { id: "post-2", title: "Arsitektur Modular" },
    };

    mocks.findMany.mockResolvedValueOnce([pendingSpam, pendingQuestion]);
    mocks.update.mockResolvedValueOnce({ ...pendingSpam, status: "SPAM" });
    mocks.create.mockResolvedValueOnce({ id: "reply-1" });

    await runCommentResponderAgent();

    // 1. The agent only picks top-level PENDING comments without an author reply.
    expect(mocks.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isAuthorReply: false,
          parentId: null,
          status: "PENDING",
          replies: { none: { isAuthorReply: true } },
        },
      })
    );

    // 2. Spam is marked SPAM and gets no reply.
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "comment-spam-1" },
      data: { status: "SPAM" },
    });

    // 3. The normal question gets one author reply linked to the parent.
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        postId: "post-2",
        parentId: "comment-question-1",
        status: "APPROVED",
        isAuthorReply: true,
      }),
    });

    // 4. The parent question is not updated, so it stays PENDING for admin approval.
    expect(mocks.update).not.toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "comment-question-1" } })
    );
  });
});
