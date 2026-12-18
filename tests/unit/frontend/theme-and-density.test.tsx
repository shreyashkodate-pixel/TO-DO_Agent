// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DensityProvider, useDensity } from "@/lib/frontend/density";
import {
  resolveEffectivePolarity,
  resolveTimeThemeFromHour,
  ThemeProvider,
  useTheme,
} from "@/lib/frontend/theme";

function ThemeProbe() {
  const { effectiveAmbient, effectivePolarity, setAmbientPreference, setPolarityPreference } =
    useTheme();
  const { density, toggleDensity } = useDensity();

  return (
    <div>
      <span data-testid="ambient">{effectiveAmbient}</span>
      <span data-testid="polarity">{effectivePolarity}</span>
      <span data-testid="density">{density}</span>
      <button type="button" onClick={() => setAmbientPreference("afternoon")}>
        Afternoon
      </button>
      <button type="button" onClick={() => setAmbientPreference("night")}>
        Night
      </button>
      <button type="button" onClick={() => setPolarityPreference("dark")}>
        Dark
      </button>
      <button type="button" onClick={toggleDensity}>
        ToggleDensity
      </button>
    </div>
  );
}

describe("Phase 3A theme & density infrastructure", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("maps hours to morning, afternoon, evening, and night ambient themes", () => {
    expect(resolveTimeThemeFromHour(6)).toBe("morning");
    expect(resolveTimeThemeFromHour(14)).toBe("afternoon");
    expect(resolveTimeThemeFromHour(19)).toBe("evening");
    expect(resolveTimeThemeFromHour(23)).toBe("night");
    expect(resolveTimeThemeFromHour(2)).toBe("night");
    expect(resolveEffectivePolarity("auto", "night", false)).toBe("dark");
    expect(resolveEffectivePolarity("light", "night", true)).toBe("light");
  });

  it("applies time-of-day, polarity, and density attributes to documentElement", () => {
    render(
      <ThemeProvider>
        <DensityProvider>
          <ThemeProbe />
        </DensityProvider>
      </ThemeProvider>,
    );

    fireEvent.click(screen.getByText("Afternoon"));
    expect(screen.getByTestId("ambient")).toHaveTextContent("afternoon");
    expect(document.documentElement.dataset.timeTheme).toBe("afternoon");

    fireEvent.click(screen.getByText("Night"));
    expect(screen.getByTestId("polarity")).toHaveTextContent("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(screen.getByText("ToggleDensity"));
    expect(screen.getByTestId("density")).toHaveTextContent("compact");
    expect(document.documentElement.dataset.density).toBe("compact");
  });
});
