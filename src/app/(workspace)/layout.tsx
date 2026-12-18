import React from "react";
import { KaryaAppShell } from "@/components/layout/karya-app-shell";

export default function WorkspaceLayout({ children }: { readonly children: React.ReactNode }) {
  return <KaryaAppShell>{children}</KaryaAppShell>;
}
