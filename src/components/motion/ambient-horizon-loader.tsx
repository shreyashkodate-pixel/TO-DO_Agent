"use client";

import dynamic from "next/dynamic";

export const LazyAmbientHorizon = dynamic(
  () => import("./ambient-horizon-canvas").then((mod) => mod.AmbientHorizonCanvas),
  { ssr: false, loading: () => null },
);
