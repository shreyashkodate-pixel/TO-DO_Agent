"use client";

import { useEffect, useRef } from "react";
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
} from "three";
import { usePrefersReducedMotion } from "@/lib/frontend/motion/reduced-motion";
import { useTheme, type EffectiveTimeTheme } from "@/lib/frontend/theme";

const AMBIENT_HEX: Record<EffectiveTimeTheme, string> = {
  morning: "#b48a46",
  afternoon: "#3b82c4",
  evening: "#b56b7d",
  night: "#6b85b3",
  neutral: "#71717a",
};

/**
 * Restrained, lazy-loaded Three.js horizon dot surface rendered exclusively behind Dashboard's
 * greeting header. Caps DPR at 1.5, pauses on hidden browser tabs, and disables under
 * `prefers-reduced-motion`. Zero glowing orbs or synthetic neon clutter.
 */
export function AmbientHorizonCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { effectiveAmbient } = useTheme();
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reducedMotion || !containerRef.current || typeof window === "undefined") {
      return;
    }

    const host = containerRef.current;
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ alpha: true, antialias: false, powerPreference: "low-power" });
    } catch {
      return;
    }

    const width = Math.max(host.clientWidth, 320);
    const height = Math.max(host.clientHeight, 96);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 2.2, 6);
    camera.lookAt(0, 0, 0);

    const cols = 18;
    const rows = 6;
    const positions = new Float32Array(cols * rows * 3);
    let ptr = 0;
    for (let ix = 0; ix < cols; ix += 1) {
      for (let iz = 0; iz < rows; iz += 1) {
        positions[ptr] = (ix - cols / 2) * 0.55;
        positions[ptr + 1] = 0;
        positions[ptr + 2] = (iz - rows / 2) * 0.55;
        ptr += 3;
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));

    const material = new PointsMaterial({
      color: new Color(AMBIENT_HEX[effectiveAmbient]),
      size: 0.06,
      transparent: true,
      opacity: 0.42,
    });

    const points = new Points(geometry, material);
    scene.add(points);

    let rafId = 0;
    let paused = document.hidden;
    let elapsed = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      if (paused) return;
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      elapsed += dt;

      const attr = geometry.getAttribute("position") as Float32BufferAttribute;
      for (let i = 0; i < cols * rows; i += 1) {
        const x = attr.getX(i);
        const z = attr.getZ(i);
        attr.setY(i, Math.sin(x * 0.8 + elapsed * 0.8) * Math.cos(z * 0.8 + elapsed * 0.6) * 0.12);
      }
      attr.needsUpdate = true;

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      paused = document.hidden;
      if (!paused) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(tick);
      } else {
        window.cancelAnimationFrame(rafId);
      }
    };

    const handleResize = () => {
      if (!host) return;
      const nextW = Math.max(host.clientWidth, 320);
      const nextH = Math.max(host.clientHeight, 96);
      camera.aspect = nextW / nextH;
      camera.updateProjectionMatrix();
      renderer.setSize(nextW, nextH);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("resize", handleResize);
    if (!paused) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", handleResize);
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [effectiveAmbient, reducedMotion]);

  if (reducedMotion) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-karya-three-backdrop=""
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-75"
    />
  );
}
