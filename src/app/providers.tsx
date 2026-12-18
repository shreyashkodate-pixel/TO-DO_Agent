"use client";

import React from "react";
import dynamic from "next/dynamic";
import { SWRConfig } from "swr";
import { ApiClientError } from "@/lib/frontend/api-client";
import { DensityProvider } from "@/lib/frontend/density";
import { SensoryProvider } from "@/lib/frontend/sensory";
import { ThemeProvider } from "@/lib/frontend/theme";
import { VoiceProvider } from "@/lib/frontend/voice/preferences";
import { WorkspaceModeProvider } from "@/lib/frontend/workspace-mode";
import { KaryaMotionProvider } from "@/components/motion/karya-motion-provider";

const LazyToaster = dynamic(() => import("@/components/ui/toaster").then((mod) => mod.Toaster), {
  ssr: false,
  loading: () => null,
});

export function KaryaProviders({ children }: { readonly children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <DensityProvider>
        <SensoryProvider>
          <KaryaMotionProvider>
            <WorkspaceModeProvider>
              <VoiceProvider>
                <SWRConfig
                  value={{
                    revalidateOnFocus: true,
                    shouldRetryOnError: (err) => {
                      if (
                        err instanceof ApiClientError &&
                        err.statusCode >= 400 &&
                        err.statusCode < 500
                      ) {
                        return false;
                      }
                      return true;
                    },
                  }}
                >
                  {children}
                  <LazyToaster />
                </SWRConfig>
              </VoiceProvider>
            </WorkspaceModeProvider>
          </KaryaMotionProvider>
        </SensoryProvider>
      </DensityProvider>
    </ThemeProvider>
  );
}
