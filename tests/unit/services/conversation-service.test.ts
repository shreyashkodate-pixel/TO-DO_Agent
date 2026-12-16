import { describe, expect, it, vi } from "vitest";
import { createConversationEntity, createConversationMessageEntity } from "@/domain/conversation";
import type { ConversationId, OwnerId } from "@/domain/ids";
import { asConversationId, asMessageId, asOwnerId } from "@/domain/ids";
import type { ConversationHistoryPort } from "@/domain/ports/conversation-history-port";
import { NotFoundError, ValidationError } from "@/infrastructure/errors";
import type { ConversationRepository } from "@/repositories/conversation-repository";
import type { UnitOfWork } from "@/repositories/unit-of-work";
import { createConversationService } from "@/services/conversation-service";
import { createServiceContext, type ServiceContext } from "@/services/service-context";

const OWNER_A = asOwnerId("owner-a");
const CONV_ID = asConversationId("conv-1");
const NOW = "2026-12-16T10:00:00.000Z";

function makeCtx(ownerId = OWNER_A): ServiceContext {
  return createServiceContext({
    identity: { ownerId, source: "synthetic_test", isSynthetic: true },
    requestId: "req-conv-1",
    timezone: "UTC",
  });
}

function makeDeps(overrides: Partial<ConversationRepository> = {}) {
  const unitOfWork: UnitOfWork = {
    runInTransaction: vi.fn(async (work) => work()),
  };
  const conversationRepository: ConversationRepository = {
    createConversation: vi.fn(),
    findConversationById: vi.fn(),
    listConversations: vi.fn(),
    appendMessage: vi.fn(),
    listMessages: vi.fn(),
    ...overrides,
  };
  const clock = { nowIso: () => NOW };
  return { unitOfWork, conversationRepository, clock };
}

describe("services/ConversationService (unit & ConversationHistoryPort compatibility)", () => {
  it("satisfies exact WP-1B ConversationHistoryPort contract without modification", async () => {
    const conv = createConversationEntity({ id: CONV_ID, ownerId: OWNER_A, nowIso: NOW });
    const msg1 = createConversationMessageEntity({
      id: asMessageId("m1"),
      conversationId: CONV_ID,
      ownerId: OWNER_A,
      role: "user",
      parts: [{ type: "text", text: "Hello" }],
      nowIso: NOW,
    });
    const { unitOfWork, conversationRepository, clock } = makeDeps({
      findConversationById: vi.fn(async () => conv),
      listMessages: vi.fn(async () => [msg1]),
      appendMessage: vi.fn(async () => msg1),
    });

    const service = createConversationService({
      conversationRepository,
      unitOfWork,
      clock,
      maxHistoryMessages: 30,
    });

    // Compile-time and runtime assignment to exact ConversationHistoryPort interface
    const port: ConversationHistoryPort = service;
    const loaded = await port.loadBoundedHistory(OWNER_A, CONV_ID, 50);
    expect(loaded).toEqual([msg1]);
    expect(conversationRepository.listMessages).toHaveBeenCalledWith(OWNER_A, CONV_ID, {
      limit: 30,
    });

    const saved = await port.persistTurnMessages(OWNER_A, CONV_ID, [
      { role: "user", parts: [{ type: "text", text: "Hello" }], clientRequestId: "req-1" },
    ]);
    expect(saved).toEqual([msg1]);
  });

  it("treats empty persistTurnMessages as deliberate no-op without opening a transaction", async () => {
    const { unitOfWork, conversationRepository, clock } = makeDeps();
    const service = createConversationService({ conversationRepository, unitOfWork, clock });

    const result = await service.persistTurnMessages(OWNER_A, CONV_ID, []);
    expect(result).toEqual([]);
    expect(unitOfWork.runInTransaction).not.toHaveBeenCalled();
    expect(conversationRepository.appendMessage).not.toHaveBeenCalled();
  });

  it("throws NotFoundError on missing or foreign-owned conversation in getById and loadBoundedHistory", async () => {
    const { unitOfWork, conversationRepository, clock } = makeDeps({
      findConversationById: vi.fn(async () => null),
    });
    const service = createConversationService({ conversationRepository, unitOfWork, clock });
    const ctx = makeCtx();

    await expect(service.getById(ctx, CONV_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.listMessages(ctx, CONV_ID)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.loadBoundedHistory(OWNER_A, CONV_ID, 10)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("validates configuration bounds, messageLimit, and malformed parts", async () => {
    const { unitOfWork, conversationRepository, clock } = makeDeps();
    expect(() =>
      createConversationService({
        conversationRepository,
        unitOfWork,
        clock,
        maxHistoryMessages: 0,
      }),
    ).toThrow(ValidationError);

    const service = createConversationService({ conversationRepository, unitOfWork, clock });
    const ctx = makeCtx();

    await expect(service.getById(ctx, CONV_ID, { messageLimit: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      service.appendMessage(ctx, {
        conversationId: CONV_ID,
        role: "user",
        parts: [],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      service.persistTurnMessages(OWNER_A, CONV_ID, [{ role: "user", parts: [] }]),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(service.loadBoundedHistory(OWNER_A, CONV_ID, 0)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(service.listMessages(ctx, "   " as ConversationId)).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(
      service.loadBoundedHistory("bad owner" as OwnerId, CONV_ID, 5),
    ).rejects.toBeInstanceOf(ValidationError);

    // listConversations delegation
    const listMock = vi.fn(async () => ({ items: [], nextCursor: null, totalCount: 0 }));
    const {
      unitOfWork: uow2,
      conversationRepository: repo2,
      clock: clock2,
    } = makeDeps({ listConversations: listMock });
    const service2 = createConversationService({
      conversationRepository: repo2,
      unitOfWork: uow2,
      clock: clock2,
    });
    expect((await service2.listConversations(ctx, { limit: 10 })).totalCount).toBe(0);
    expect(listMock).toHaveBeenCalledWith(OWNER_A, { limit: 10 });

    // Default options on listConversations, listMessages, and foreign/missing persistTurnMessages failure
    await service2.listConversations(ctx);
    expect(listMock).toHaveBeenLastCalledWith(OWNER_A, {});

    const conv = createConversationEntity({ id: CONV_ID, ownerId: OWNER_A, nowIso: NOW });
    const {
      unitOfWork: uow3,
      conversationRepository: repo3,
      clock: clock3,
    } = makeDeps({
      findConversationById: vi.fn(async () => conv),
      listMessages: vi.fn(async () => []),
      appendMessage: vi.fn(async () => {
        throw new NotFoundError("Conversation was not found.");
      }),
    });
    const service3 = createConversationService({
      conversationRepository: repo3,
      unitOfWork: uow3,
      clock: clock3,
      maxHistoryMessages: 15,
    });
    await service3.listMessages(ctx, CONV_ID);
    expect(repo3.listMessages).toHaveBeenCalledWith(OWNER_A, CONV_ID, { limit: 15 });
    await expect(
      service3.persistTurnMessages(OWNER_A, CONV_ID, [
        { role: "user", parts: [{ type: "text", text: "Missing conv" }] },
      ]),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
