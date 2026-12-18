// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AmbientHorizonCanvas } from "@/components/motion/ambient-horizon-canvas";
import { KaryaMotionProvider } from "@/components/motion/karya-motion-provider";
import { LenisScrollShell } from "@/components/motion/lenis-scroll-shell";
import { SensoryControls } from "@/components/sensory/sensory-controls";
import { DEFAULT_SENSORY_PREFERENCES, SensoryProvider, useSensory } from "@/lib/frontend/sensory";
import { ThemeProvider } from "@/lib/frontend/theme";
import { WorkspaceModeProvider } from "@/lib/frontend/workspace-mode";

function SensoryProbe() {
  const { preferences, triggerHaptic } = useSensory();
  return (
    <div>
      <span data-testid="sound-state">{String(preferences.soundEnabled)}</span>
      <span data-testid="haptic-state">{String(preferences.hapticEnabled)}</span>
      <button type="button" onClick={() => triggerHaptic("success")}>
        TriggerHaptic
      </button>
    </div>
  );
}

describe("Phase 3E Motion & Sensory Experience", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("keeps sound and haptics strictly OFF by default and independently configurable", async () => {
    expect(DEFAULT_SENSORY_PREFERENCES.soundEnabled).toBe(false);
    expect(DEFAULT_SENSORY_PREFERENCES.hapticEnabled).toBe(false);

    const vibrateSpy = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrateSpy,
      configurable: true,
    });

    render(
      <SensoryProvider>
        <SensoryControls />
        <SensoryProbe />
      </SensoryProvider>,
    );

    expect(screen.getByTestId("sound-state")).toHaveTextContent("false");
    expect(screen.getByTestId("haptic-state")).toHaveTextContent("false");

    // Disabled by default: triggerHaptic must be a no-op
    fireEvent.click(screen.getByRole("button", { name: "TriggerHaptic" }));
    expect(vibrateSpy).not.toHaveBeenCalled();

    // Open popover and enable only Haptics while Sound remains OFF
    fireEvent.click(screen.getByRole("button", { name: /sound and haptic preferences/i }));
    const hapticSwitch = await screen.findByRole("switch", { name: /toggle haptic feedback/i });
    fireEvent.click(hapticSwitch);

    expect(screen.getByTestId("haptic-state")).toHaveTextContent("true");
    expect(screen.getByTestId("sound-state")).toHaveTextContent("false");

    fireEvent.click(screen.getByRole("button", { name: "TriggerHaptic" }));
    expect(vibrateSpy).toHaveBeenCalledWith([14, 24, 18]);
  });

  it("disables AmbientHorizonCanvas and renders velocity hairline safely under prefers-reduced-motion", () => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const { container } = render(
      <ThemeProvider>
        <KaryaMotionProvider>
          <WorkspaceModeProvider>
            <LenisScrollShell>
              <AmbientHorizonCanvas />
              <div data-testid="content">Workspace Body</div>
            </LenisScrollShell>
          </WorkspaceModeProvider>
        </KaryaMotionProvider>
      </ThemeProvider>,
    );

    expect(screen.getByTestId("content")).toBeInTheDocument();
    expect(container.querySelector("[data-karya-three-backdrop]")).toBeNull();
    expect(container.querySelector("[data-karya-velocity-hairline]")).toBeInTheDocument();
  });
});
