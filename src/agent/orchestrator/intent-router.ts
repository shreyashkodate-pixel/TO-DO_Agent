import type { AgentRoleId } from "@/agent/tools/types";
import { ConflictError, ValidationError } from "@/infrastructure/errors";
import type { AgentPlanHop, IntentRoutingPlan } from "./types";

const PRIORITY_RE = /\b(priorit\w*|urgent|urgency|important|rank\w*|triage)\b/i;
const PRIORITY_MODIFICATION_RE =
  /\b(change|set|update|modify|adjust|raise|lower|bump|mark)\s+(?:the\s+|my\s+)?priority\b|\bpriority\s+(?:of|for)\b|\bprioritize\b|\breprioritize\b/i;
const TASK_CREATE_LATIN_RE =
  /\b(create|add|make)\b|\bnew\s+(?:high|low|medium|urgent)?\s*(?:priority\s+)?(?:task|todo|to-do)\b|\b(?:bana\s*(?:do|de|dein|o)?|banao|banado|jod\s*(?:do|de|o)?|jodo|daal\s*do|tayyar\s*kar\w*|tayar\s*kar\w*|add\s*kar\w*)\b/i;
const TASK_CREATE_DEVANAGARI_RE =
  /(बनाएं|बनाओ|बना\s*दो|बना\s*दे|जोड़ें|जोड़ो|जोड़\s*दो|नया\s*काम|नया\s*टास्क|तयार\s*करा|तयार\s*कर|जोडा|नवीन\s*काम|नवीन\s*टास्क)/u;
const PLANNING_RE = /\b(plan\w*|schedul\w*|today|weekly|day|week|overdue|upcoming|agenda)\b/i;
const PRODUCTIVITY_RE =
  /\b(productivity|stats|report\w*|summary|progress|how many completed|metrics)\b/i;
const REMINDER_RE = /\b(remind\w*|alert\w*|notif\w*)\b/i;
const HABIT_RE = /\b(habit\w*|streak\w*|daily routine)\b/i;
const RESEARCH_RE = /\b(research|web search|search online|look up online|google|browse)\b/i;
const MEMORY_RE = /\b(remember my|save preference|store memory|memorize|forget my preference)\b/i;
const MUTATING_TASK_VERB_RE =
  /\b(create|add|update|edit|complete|finish|reopen|restore|delete|remove|trash)\b/i;
const TASK_VERB_RE =
  /\b(task|tasks|todo|to-do|create|add|update|edit|complete|finish|done|reopen|restore|delete|remove|trash|pending)\b/i;

/**
 * Deterministic-first intent classifier routing requests to one or coordinated specialist roles
 * within bounded hop and depth budgets.
 */
export function defaultClassifyIntent(
  message: string,
  limits: { readonly maxHopsPerRequest: number; readonly maxDelegationDepth: number },
): IntentRoutingPlan {
  const hops: AgentPlanHop[] = [];
  const trimmed = message.trim();

  if (MEMORY_RE.test(trimmed)) {
    hops.push({
      agentId: "memory-agent",
      goal: trimmed,
      reason: "User asked to store or retrieve durable preferences/memory.",
    });
    return { intent: "memory_policy_check", hops };
  }

  if (RESEARCH_RE.test(trimmed)) {
    hops.push({
      agentId: "research-agent",
      goal: trimmed,
      reason: "User requested external web/research lookup.",
    });
    return { intent: "research_gated", hops };
  }

  if (HABIT_RE.test(trimmed) && !TASK_VERB_RE.test(trimmed)) {
    hops.push({
      agentId: "habit-agent",
      goal: trimmed,
      reason: "User asked about habit or streak tracking.",
    });
    return { intent: "habit_deferred", hops };
  }

  if (REMINDER_RE.test(trimmed) && !TASK_VERB_RE.test(trimmed)) {
    hops.push({
      agentId: "reminder-agent",
      goal: trimmed,
      reason: "User asked about reminders or alerts.",
    });
    return { intent: "reminder_advisory", hops };
  }

  if (
    PRODUCTIVITY_RE.test(trimmed) &&
    !PLANNING_RE.test(trimmed) &&
    !PRIORITY_RE.test(trimmed) &&
    !MUTATING_TASK_VERB_RE.test(trimmed)
  ) {
    hops.push({
      agentId: "productivity-agent",
      goal: trimmed,
      reason: "User requested factual task completion or backlog summary.",
    });
    return { intent: "productivity_summary", hops };
  }

  const wantsPriority = PRIORITY_RE.test(trimmed);
  const wantsPlanning = PLANNING_RE.test(trimmed);
  const wantsTask = TASK_VERB_RE.test(trimmed);
  const isExplicitTaskCreate =
    (TASK_CREATE_LATIN_RE.test(trimmed) || TASK_CREATE_DEVANAGARI_RE.test(trimmed)) &&
    !PRIORITY_MODIFICATION_RE.test(trimmed);

  // Explicit task creation must take precedence over priority keywords (OD-028-BUG-01)
  if (isExplicitTaskCreate && wantsPlanning) {
    hops.push({
      agentId: "task-agent",
      goal: trimmed,
      reason: "Step 1: create task with requested attributes including priority.",
    });
    if (limits.maxHopsPerRequest >= 2) {
      hops.push({
        agentId: "planning-agent",
        goal: trimmed,
        reason: "Step 2: incorporate newly created task into proposed plan.",
      });
    }
    return { intent: "task_and_plan", hops };
  }

  if (isExplicitTaskCreate) {
    hops.push({
      agentId: "task-agent",
      goal: trimmed,
      reason: "Explicit task creation request routed to task-agent.",
    });
    return { intent: "task_management", hops };
  }

  // Explicit coordinated multi-agent flows: mutate/handle task or reprioritize, then plan
  if (wantsPriority && wantsPlanning) {
    hops.push({
      agentId: "priority-agent",
      goal: trimmed,
      reason: "Step 1: assess/update priorities safely.",
    });
    if (limits.maxHopsPerRequest >= 2) {
      hops.push({
        agentId: "planning-agent",
        goal: trimmed,
        reason: "Step 2: organize prioritized tasks into a proposed schedule.",
      });
    }
    return { intent: "prioritize_and_plan", hops };
  }

  if (wantsTask && wantsPlanning) {
    hops.push({
      agentId: "task-agent",
      goal: trimmed,
      reason: "Step 1: handle P0 task action.",
    });
    if (limits.maxHopsPerRequest >= 2) {
      hops.push({
        agentId: "planning-agent",
        goal: trimmed,
        reason: "Step 2: incorporate updated task state into proposed plan.",
      });
    }
    return { intent: "task_and_plan", hops };
  }

  if (wantsPriority) {
    hops.push({
      agentId: "priority-agent",
      goal: trimmed,
      reason: "User asked to prioritize or adjust task priority.",
    });
    return { intent: "priority_management", hops };
  }

  if (wantsPlanning) {
    hops.push({
      agentId: "planning-agent",
      goal: trimmed,
      reason: "User asked for schedule or time-based task planning.",
    });
    return { intent: "schedule_planning", hops };
  }

  hops.push({
    agentId: "task-agent",
    goal: trimmed,
    reason: "Default P0 task assistant routing.",
  });
  return { intent: "task_management", hops };
}

/**
 * Validates routing hops to forbid cycles, duplicate specialist invocations, empty plans, and budget overflow.
 */
export function validateRoutingPlan(
  plan: IntentRoutingPlan,
  limits: { readonly maxHopsPerRequest: number; readonly maxDelegationDepth: number },
): void {
  if (!Array.isArray(plan.hops) || plan.hops.length === 0) {
    throw new ValidationError("Routing plan must contain at least one specialist hop.");
  }
  if (plan.hops.length > limits.maxHopsPerRequest) {
    throw new ConflictError(
      `Routing plan exceeds maxHopsPerRequest (${plan.hops.length} > ${limits.maxHopsPerRequest}).`,
    );
  }
  if (limits.maxDelegationDepth < 1) {
    throw new ConflictError("maxDelegationDepth must be at least 1 to dispatch a specialist.");
  }

  const visited = new Set<AgentRoleId>();
  for (const hop of plan.hops) {
    if (visited.has(hop.agentId)) {
      throw new ConflictError(
        `Delegation cycle or repeated hop detected for agent "${hop.agentId}".`,
      );
    }
    visited.add(hop.agentId);
  }
}
