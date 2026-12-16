import { describe } from "vitest";
import { InMemoryAgentRunRepository } from "@/repositories/in-memory/in-memory-agent-run-repository";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import { InMemoryPendingActionRepository } from "@/repositories/in-memory/in-memory-pending-action-repository";
import { InMemoryStore, InMemoryUnitOfWork } from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { registerRepositoryContractParitySuite } from "../../shared/repository-contract-suite";

describe("WP-2E Repository Contract Parity (InMemory)", () => {
  registerRepositoryContractParitySuite(async (fn) => {
    const store = new InMemoryStore({ now: () => "2026-12-16T10:00:00.000Z" });
    await fn({
      unitOfWork: new InMemoryUnitOfWork(store),
      taskRepository: new InMemoryTaskRepository(store),
      conversationRepository: new InMemoryConversationRepository(store),
      pendingActionRepository: new InMemoryPendingActionRepository(store),
      agentRunRepository: new InMemoryAgentRunRepository(store),
    });
  });
});
