"use client";

import React from "react";
import { LazyMotion, MotionConfig } from "motion/react";

const loadMotionFeatures = () => import("./motion-features").then((mod) => mod.domAnimation);

export function KaryaMotionProvider({ children }: { readonly children: React.ReactNode }) {
  return (
    <LazyMotion features={loadMotionFeatures} strict={false}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
