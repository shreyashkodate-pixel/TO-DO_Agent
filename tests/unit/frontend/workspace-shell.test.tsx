// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KaryaAppShell } from "@/components/layout/karya-app-shell";
import { DensityProvider } from "@/lib/frontend/density";
import { KARYA_NAV_ITEMS } from "@/lib/frontend/navigation";
import { ThemeProvider } from "@/lib/frontend/theme";
import { WorkspaceModeProvider } from "@/lib/frontend/workspace-mode";
import { VoiceProvider } from "@/lib/frontend/voice/preferences";

vi.mock("next/navigation", () => ({
  usePathname: () => "/today",
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("WP-R2 KaryaAppShell (Push-Back Menu, Morph Navigation & V2 Chrome)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders V2 sidebar sections, Push-Back Menu, Morph collapse, and preserves mode toggle", () => {
    const { container } = render(
      <ThemeProvider>
        <DensityProvider>
          <WorkspaceModeProvider>
            <VoiceProvider>
              <KaryaAppShell>
                <p>Main Content</p>
              </KaryaAppShell>
            </VoiceProvider>
          </WorkspaceModeProvider>
        </DensityProvider>
      </ThemeProvider>,
    );

    expect(container.textContent).not.toContain("Turn intention into action");
    expect(container.textContent).not.toContain("Nudge");

    // Mode toggle & Ask Karya present
    expect(screen.getByRole("radiogroup", { name: "Workspace mode" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask Karya" })).toBeInTheDocument();

    // Push-Back Menu toggle & Escape close
    const pushBtn = screen.getByRole("button", { name: "Toggle navigation menu" });
    expect(pushBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(pushBtn);
    expect(pushBtn).toHaveAttribute("aria-expanded", "true");

    // Primary Uizard nav items are exposed when Push-Back Menu is opened
    for (const item of KARYA_NAV_ITEMS.filter((i) => i.group === "primary")) {
      const links = screen.getAllByRole("link", { name: item.label });
      expect(links.length).toBeGreaterThan(0);
    }

    fireEvent.keyDown(window, { key: "Escape" });
    expect(pushBtn).toHaveAttribute("aria-expanded", "false");
  });
});
