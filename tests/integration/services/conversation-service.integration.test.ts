import { describe, expect, it, vi } from "vitest";
import { asConversationId, asOwnerId } from "@/domain/ids";
import type { ConversationHistoryPort } from "@/domain/ports/conversation-history-port";
import { NotFoundError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { createConversationService } from "@/services/conversation-service";
import { createServiceContext } from "@/services/service-context";

const OWNER_A = asOwnerId("owner-a");
const OWNER_B = asOwnerId("owner-b");

function makeHarness() {
  let tick = 0;
  const clock = {
    nowIso: () => new Date(Date.parse("2026-12-16T10:00:00.000Z") + tick++ * 1000).toISOString(),
  };
  const store = new InMemoryStore({ now: () => clock.nowIso() });
  const unitOfWork = new InMemoryUnitOfWork(store);
  const conversationRepository = new InMemoryConversationRepository(store);
  const conversationService = createConversationService({
    conversationRepository,
    unitOfWork,
    clock,
    maxHistoryMessages: 30,
  });

  const ctxA = createServiceContext({
    identity: { ownerId: OWNER_A, source: "synthetic_test", isSynthetic: true },
    requestId: "req-a",
    timezone: "UTC",
  });
  const ctxB = createServiceContext({
    identity: { ownerId: OWNER_B, source: "synthetic_test", isSynthetic: true },
    requestId: "req-b",
    timezone: "UTC",
  });

  return { store, unitOfWork, conversationRepository, conversationService, ctxA, ctxB };
}

describe("services/ConversationService (integration)", () => {
  it("isolates conversations across owners, caps history at 30 messages, and deduplicates clientRequestId", async () => {
    const { conversationService, ctxA, ctxB } = makeHarness();

    const convA = await conversationService.createConversation(ctxA, { title: "Owner A thread" });
    await expect(conversationService.getById(ctxB, convA.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      conversationService.appendMessage(ctxB, {
        conversationId: convA.id,
        role: "user",
        parts: [{ type: "text", text: "Hijack" }],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    for (let i = 1; i <= 35; i++) {
      await conversationService.appendMessage(ctxA, {
        conversationId: convA.id,
        role: i % 2 === 1 ? "user" : "assistant",
        parts: [{ type: "text", text: `turn-${i}` }],
        clientRequestId: `req-${i}`,
      });
    }

    // Reconnect retry does not duplicate message
    const dup = await conversationService.appendMessage(ctxA, {
      conversationId: convA.id,
      role: "user",
      parts: [{ type: "text", text: "turn-35 retry" }],
      clientRequestId: "req-35",
    });
    expect(dup.parts[0]).toEqual({ type: "text", text: "turn-35" });

    const { conversation, messages } = await conversationService.getById(ctxA, convA.id, {
      messageLimit: 100,
    });
    expect(conversation.id).toBe(convA.id);
    expect(messages.length).toBe(30);
    expect(messages[0]?.parts[0]).toEqual({ type: "text", text: "turn-6" });
    expect(messages[29]?.parts[0]).toEqual({ type: "text", text: "turn-35" });
  });

  it("rolls back entire turn atomically on persistTurnMessages failure and handles empty turn as no-op", async () => {
    const { unitOfWork, conversationRepository, conversationService, ctxA, ctxB } = makeHarness();
    const port: ConversationHistoryPort = conversationService;
    const convA = await conversationService.createConversation(ctxA, { title: "Atomic turn" });

    // Owner B cannot listConversations, listMessages, loadBoundedHistory, or persistTurnMessages against Owner A
    expect((await conversationService.listConversations(ctxB)).totalCount).toBe(0);
    await expect(conversationService.listMessages(ctxB, convA.id)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(port.loadBoundedHistory(OWNER_B, convA.id, 10)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(
      port.persistTurnMessages(OWNER_B, convA.id, [
        { role: "user", parts: [{ type: "text", text: "Hijack turn" }] },
      ]),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      port.persistTurnMessages(OWNER_A, asConversationId("conv-missing"), [
        { role: "user", parts: [{ type: "text", text: "Missing conv" }] },
      ]),
    ).rejects.toBeInstanceOf(NotFoundError);

    // Empty turn is a deliberate no-op without opening a UnitOfWork transaction
    const uowSpy = vi.spyOn(unitOfWork, "runInTransaction");
    const emptyResult = await port.persistTurnMessages(OWNER_A, convA.id, []);
    expect(emptyResult).toEqual([]);
    expect(uowSpy).not.toHaveBeenCalled();
    uowSpy.mockRestore();
    expect((await port.loadBoundedHistory(OWNER_A, convA.id, 30)).length).toBe(0);

    // Inject failure on 2nd appendMessage call inside persistTurnMessages
    const originalAppend = conversationRepository.appendMessage.bind(conversationRepository);
    let callCount = 0;
    const spy = vi
      .spyOn(conversationRepository, "appendMessage")
      .mockImplementation(async (ownerId, input) => {
        callCount++;
        if (callCount === 2) {
          throw new Error("Simulated storage fault on assistant message");
        }
        return originalAppend(ownerId, input);
      });

    await expect(
      port.persistTurnMessages(OWNER_A, convA.id, [
        { role: "user", parts: [{ type: "text", text: "Create task" }] },
        { role: "assistant", parts: [{ type: "text", text: "Created" }] },
      ]),
    ).rejects.toThrow("Simulated storage fault on assistant message");

    spy.mockRestore();

    // First message MUST be rolled back atomically
    expect(await port.loadBoundedHistory(OWNER_A, convA.id, 30)).toEqual([]);

    // Valid non-empty turn + sequential turns persist atomically and preserve chronological slicing
    const persisted = await port.persistTurnMessages(OWNER_A, convA.id, [
      { role: "user", parts: [{ type: "text", text: "Create task" }], clientRequestId: "c1" },
      {
        role: "assistant",
        parts: [
          { type: "agent-event", eventType: "agent.completed", agentId: "task-agent" },
          { type: "text", text: "Created" },
        ],
        clientRequestId: "c2",
      },
    ]);
    expect(persisted.length).toBe(2);

    await port.persistTurnMessages(OWNER_A, convA.id, [
      { role: "user", parts: [{ type: "text", text: "List tasks" }], clientRequestId: "c3" },
    ]);
    await port.persistTurnMessages(OWNER_A, convA.id, [
      {
        role: "assistant",
        parts: [{ type: "text", text: "Here are 3 tasks" }],
        clientRequestId: "c4",
      },
    ]);

    expect((await port.loadBoundedHistory(OWNER_A, convA.id, 30)).length).toBe(4);
    const latestTwo = await conversationService.listMessages(ctxA, convA.id, { limit: 2 });
    expect(latestTwo.map((m) => (m.parts[0] as { text?: string }).text)).toEqual([
      "List tasks",
      "Here are 3 tasks",
    ]);
  });
});
