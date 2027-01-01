import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as signupPost } from "@/app/api/auth/signup/route";
import { GET as taskGet } from "@/app/api/tasks/[taskId]/route";
import { POST as tasksPost } from "@/app/api/tasks/route";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { parseEnv } from "@/infrastructure/env";

function extractCookiePair(response: Response): string {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) {
    throw new Error("Expected Set-Cookie header.");
  }
  return setCookie.split(";")[0]!;
}

describe("Phase 5 session auth API flow", () => {
  beforeEach(() => {
    const env = parseEnv({
      NODE_ENV: "test",
      IDENTITY_MODE: "session",
      ENABLE_SYNTHETIC_IDENTITY: "false",
      STORAGE_MODE: "memory",
    });
    setTestApiRuntime(createApiRuntime({ env }));
  });

  afterEach(() => {
    resetApiRuntime();
  });

  it("enforces fail-closed auth, supports signup/login/logout, and isolates two real users", async () => {
    // 1. Unauthenticated access fails closed
    const unauthSession = await sessionGet(new Request("http://localhost:3000/api/auth/session"));
    expect(unauthSession.status).toBe(200);
    const unauthBody = (await unauthSession.json()) as {
      data: { authenticated: boolean; user: unknown };
    };
    expect(unauthBody.data.authenticated).toBe(false);
    expect(unauthBody.data.user).toBeNull();

    const unauthCreate = await tasksPost(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Should fail" }),
      }),
    );
    expect(unauthCreate.status).toBe(401);

    // 2. Cross-origin signup is rejected
    const crossOriginSignup = await signupPost(
      new Request("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
        },
        body: JSON.stringify({
          displayName: "Evil",
          email: "evil@example.com",
          password: "password-123",
        }),
      }),
    );
    expect(crossOriginSignup.status).toBe(403);

    // 3. User A signs up & creates a task
    const signupA = await signupPost(
      new Request("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Alice",
          email: "alice@example.com",
          password: "alice-password-123",
        }),
      }),
    );
    expect(signupA.status).toBe(201);
    const cookieA = extractCookiePair(signupA);

    const createTaskA = await tasksPost(
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookieA },
        body: JSON.stringify({ title: "Alice private task" }),
      }),
    );
    expect(createTaskA.status).toBe(201);
    const taskABody = (await createTaskA.json()) as { data: { id: string } };
    const taskAId = taskABody.data.id;

    // 4. User B signs up & attempts IDOR read on User A's task
    const signupB = await signupPost(
      new Request("http://localhost:3000/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: "Bob",
          email: "bob@example.com",
          password: "bob-password-123",
        }),
      }),
    );
    expect(signupB.status).toBe(201);
    const cookieB = extractCookiePair(signupB);

    const idorRead = await taskGet(
      new Request(`http://localhost:3000/api/tasks/${taskAId}`, {
        headers: { Cookie: cookieB },
      }),
      { params: Promise.resolve({ taskId: taskAId }) },
    );
    expect(idorRead.status).toBe(404);

    // 5. Logout revokes cookie A immediately
    const logoutA = await logoutPost(
      new Request("http://localhost:3000/api/auth/logout", {
        method: "POST",
        headers: { Cookie: cookieA },
      }),
    );
    expect(logoutA.status).toBe(200);

    const afterLogout = await taskGet(
      new Request(`http://localhost:3000/api/tasks/${taskAId}`, {
        headers: { Cookie: cookieA },
      }),
      { params: Promise.resolve({ taskId: taskAId }) },
    );
    expect(afterLogout.status).toBe(401);

    // 6. Login restores access to User A's task
    const loginA = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "alice-password-123",
        }),
      }),
    );
    expect(loginA.status).toBe(200);
    const newCookieA = extractCookiePair(loginA);

    const readAfterLogin = await taskGet(
      new Request(`http://localhost:3000/api/tasks/${taskAId}`, {
        headers: { Cookie: newCookieA },
      }),
      { params: Promise.resolve({ taskId: taskAId }) },
    );
    expect(readAfterLogin.status).toBe(200);
  });
});
