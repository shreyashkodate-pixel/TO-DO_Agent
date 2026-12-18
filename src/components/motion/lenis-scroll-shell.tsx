"use client";

import React, { useEffect, useRef } from "react";
import Lenis from "lenis";
import { usePrefersReducedMotion } from "@/lib/frontend/motion/reduced-motion";
import { useWorkspaceMode } from "@/lib/frontend/workspace-mode";
import { loadGsapRuntime } from "./gsap-interactions";

/**
 * Manages desktop-only outer-shell smooth scrolling via Lenis while strictly isolating nested
 * chat scrollers (`data-lenis-prevent`), drawers/dialogs, mobile touch (`syncTouch: false`), and
 * full-screen Agentic mode. Also renders a subtle scroll velocity hairline at viewport top.
 */
export function LenisScrollShell({ children }: { readonly children: React.ReactNode }) {
  const { mode } = useWorkspaceMode();
  const reducedMotion = usePrefersReducedMotion();
  const hairlineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || reducedMotion || mode === "agentic") {
      return;
    }

    const desktopQuery = window.matchMedia?.("(min-width: 1024px)");
    if (desktopQuery && !desktopQuery.matches) {
      return;
    }

    let scrollTriggerUpdate: (() => void) | null = null;
    void loadGsapRuntime().then((loaded) => {
      if (loaded) {
        scrollTriggerUpdate = () => loaded.ScrollTrigger.update();
      }
    });

    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      syncTouch: false,
      prevent: (node) =>
        Boolean(
          node.closest?.(
            "[data-lenis-prevent], [role='dialog'], [data-radix-popper-content-wrapper]",
          ),
        ),
    });

    const hairlineEl = hairlineRef.current;
    let rafId = 0;

    lenis.on("scroll", (instance) => {
      scrollTriggerUpdate?.();
      if (hairlineEl) {
        const clamped = Math.min(1, Math.abs(instance.velocity) / 14);
        hairlineEl.style.opacity = clamped > 0.02 ? String(0.15 + clamped * 0.55) : "0";
        hairlineEl.style.transform = `scaleX(${(0.2 + clamped * 0.8).toFixed(3)})`;
      }
    });

    const onFrame = (time: number) => {
      lenis.raf(time);
      rafId = window.requestAnimationFrame(onFrame);
    };

    rafId = window.requestAnimationFrame(onFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (hairlineEl) {
        hairlineEl.style.opacity = "0";
      }
      lenis.destroy();
    };
  }, [mode, reducedMotion]);

  return (
    <>
      <div
        ref={hairlineRef}
        aria-hidden="true"
        data-karya-velocity-hairline=""
        className="pointer-events-none fixed top-0 right-0 left-0 z-50 h-[2px] origin-left bg-[var(--accent-primary)] opacity-0 transition-opacity duration-150"
      />
      {children}
    </>
  );
}
