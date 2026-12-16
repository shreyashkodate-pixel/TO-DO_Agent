import { describe, expect, it } from "vitest";
import { asConversationId, asOwnerId } from "@/domain/ids";
import { NotFoundError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryStore } from "@/repositories/in-memory/in-memory-store";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

describe("repositories/in-memory/InMemoryConversationRepository (WP-1B)", () => {
  it("isolates conversations across owners and supports cursor pagination", async () => {
    let tick = 0;
    const store = new InMemoryStore({
      now: () => new Date(Date.parse("2026-12-16T10:00:00.000Z") + tick++ * 1000).toISOString(),
    });
    const repo = new InMemoryConversationRepository(store);

    const c1 = await repo.createConversation(OWNER_A, { title: "Conv 1" });
    const c2 = await repo.createConversation(OWNER_A, { title: "Conv 2" });
    const c3 = await repo.createConversation(OWNER_A, { title: "Conv 3" });
    const cB = await repo.createConversation(OWNER_B, { title: "Owner B conv" });

    expect(await repo.findConversationById(OWNER_B, c1.id)).toBeNull();
    await expect(
      repo.appendMessage(OWNER_B, {
        conversationId: c1.id,
        role: "user",
        parts: [{ type: "text", text: "Hijack" }],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const page1 = await repo.listConversations(OWNER_A, { limit: 2 });
    expect(page1.totalCount).toBe(3);
    expect(page1.items.map((c) => c.id)).toEqual([c3.id, c2.id]);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await repo.listConversations(OWNER_A, { limit: 2, cursor: page1.nextCursor! });
    expect(page2.items.map((c) => c.id)).toEqual([c1.id]);
    expect(page2.nextCursor).toBeNull();

    expect((await repo.listConversations(OWNER_B)).items.map((c) => c.id)).toEqual([cB.id]);
    expect(await repo.listMessages(OWNER_B, c1.id)).toEqual([]);
    expect(await repo.listMessages(OWNER_A, asConversationId("nonexistent"))).toEqual([]);
  });

  it("enforces 30-message cap in chronological order and clientRequestId deduplication", async () => {
    const store = new InMemoryStore();
    const repo = new InMemoryConversationRepository(store);
    const conv = await repo.createConversation(OWNER_A, {
      title: "Bounded",
      nowIso: "2026-12-16T10:00:00.000Z",
    });

    // Append 35 messages
    for (let i = 1; i <= 35; i++) {
      const ts = new Date(Date.parse("2026-12-16T10:00:00.000Z") + i * 1000).toISOString();
      await repo.appendMessage(OWNER_A, {
        conversationId: conv.id,
        role: i % 2 === 1 ? "user" : "assistant",
        parts: [{ type: "text", text: `msg-${i}` }],
        clientRequestId: `req-${i}`,
        nowIso: ts,
      });
    }

    // Duplicate clientRequestId + role returns existing message without creating duplicate
    const dup = await repo.appendMessage(OWNER_A, {
      conversationId: conv.id,
      role: "user",
      parts: [{ type: "text", text: "msg-35 retry" }],
      clientRequestId: "req-35",
      nowIso: "2026-12-16T10:05:00.000Z",
    });
    expect(dup.parts[0]).toEqual({ type: "text", text: "msg-35" });

    // Even requesting limit: 100 caps at 30 newest messages in chronological order
    const window = await repo.listMessages(OWNER_A, conv.id, { limit: 100 });
    expect(window.length).toBe(30);
    expect(window[0]?.parts[0]).toEqual({ type: "text", text: "msg-6" });
    expect(window[29]?.parts[0]).toEqual({ type: "text", text: "msg-35" });
  });
});
