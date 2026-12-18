import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/frontend/cn";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-medium leading-tight tracking-[0.01em] whitespace-nowrap",
  {
    variants: {
      variant: {
        neutral: "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)]",
        primary: "border-transparent bg-[var(--accent-soft)] text-[var(--accent-primary)]",
        success: "border-transparent bg-[var(--status-success-soft)] text-[var(--status-success)]",
        warning: "border-transparent bg-[var(--status-warning-soft)] text-[var(--status-warning)]",
        danger: "border-transparent bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
        info: "border-transparent bg-[var(--status-info-soft)] text-[var(--status-info)]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
