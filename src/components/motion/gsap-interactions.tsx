"use client";

import { useEffect, useRef } from "react";
import type { Flip as FlipPlugin } from "gsap/Flip";
import type { ScrollTrigger as ScrollTriggerPlugin } from "gsap/ScrollTrigger";
import { usePrefersReducedMotion } from "@/lib/frontend/motion/reduced-motion";

interface LoadedGsap {
  readonly gsap: (typeof import("gsap"))["default"];
  readonly Flip: typeof FlipPlugin;
  readonly ScrollTrigger: typeof ScrollTriggerPlugin;
}

let gsapPromise: Promise<LoadedGsap> | null = null;
let pluginsRegistered = false;

export async function loadGsapRuntime(): Promise<LoadedGsap | null> {
  if (typeof window === "undefined") {
    return null;
  }
  if (!gsapPromise) {
    gsapPromise = Promise.all([
      import("gsap"),
      import("gsap/CustomEase"),
      import("gsap/Flip"),
      import("gsap/ScrollTrigger"),
    ]).then(([gsapMod, customEaseMod, flipMod, scrollTriggerMod]) => {
      const gsap = gsapMod.default;
      if (!pluginsRegistered) {
        gsap.registerPlugin(customEaseMod.CustomEase, flipMod.Flip, scrollTriggerMod.ScrollTrigger);
        customEaseMod.CustomEase.create("karya.ease", "M0,0 C0.22,1 0.36,1 1,1");
        pluginsRegistered = true;
      }
      return { gsap, Flip: flipMod.Flip, ScrollTrigger: scrollTriggerMod.ScrollTrigger };
    });
  }
  return gsapPromise;
}

/**
 * Dynamically loads GSAP ScrollTrigger post-hydration and applies restrained parallax
 * strictly to decorative ambient layers (`[data-karya-parallax]`) inside Dashboard.
 */
export function useDashboardAmbientParallax(
  containerRef: React.RefObject<HTMLElement | null>,
): void {
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reducedMotion || !containerRef.current) {
      return;
    }

    let cancelled = false;
    let revertCtx: (() => void) | undefined;

    void loadGsapRuntime().then((loaded) => {
      if (cancelled || !loaded || !containerRef.current) return;
      const { gsap } = loaded;
      const ctx = gsap.context(() => {
        const layers = gsap.utils.toArray<HTMLElement>("[data-karya-parallax]");
        for (const layer of layers) {
          gsap.to(layer, {
            y: -18,
            ease: "none",
            scrollTrigger: {
              trigger: containerRef.current,
              start: "top top",
              end: "bottom top",
              scrub: 0.6,
            },
          });
        }
      }, containerRef);
      revertCtx = () => ctx.revert();
    });

    return () => {
      cancelled = true;
      revertCtx?.();
    };
  }, [containerRef, reducedMotion]);
}

/**
 * Dynamically loads GSAP Flip for task-row-to-card expansion without adding GSAP to
 * the initial route JavaScript bundle.
 */
export function useFlipExpandTransition(activeKey: string | null) {
  const reducedMotion = usePrefersReducedMotion();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const previousStateRef = useRef<ReturnType<(typeof FlipPlugin)["getState"]> | null>(null);
  const flipRef = useRef<typeof FlipPlugin | null>(null);

  useEffect(() => {
    if (reducedMotion) return;
    void loadGsapRuntime().then((loaded) => {
      if (loaded) {
        flipRef.current = loaded.Flip;
      }
    });
  }, [reducedMotion]);

  const captureBeforeToggle = () => {
    if (reducedMotion || !containerRef.current || !flipRef.current) return;
    const targets = containerRef.current.querySelectorAll<HTMLElement>("[data-task-flip]");
    if (targets.length > 0) {
      previousStateRef.current = flipRef.current.getState(targets);
    }
  };

  useEffect(() => {
    if (reducedMotion || !previousStateRef.current || !flipRef.current) {
      previousStateRef.current = null;
      return;
    }
    const state = previousStateRef.current;
    previousStateRef.current = null;
    flipRef.current.from(state, {
      duration: 0.24,
      ease: "karya.ease",
      absolute: false,
      prune: true,
    });
  }, [activeKey, reducedMotion]);

  return { containerRef, captureBeforeToggle };
}
