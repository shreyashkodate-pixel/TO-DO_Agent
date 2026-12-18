import * as React from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/frontend/cn";

const alertVariants = cva(
  "relative flex w-full items-start gap-3 rounded-lg border px-4 py-3 text-[13px] leading-relaxed",
  {
    variants: {
      variant: {
        default: "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-primary)]",
        info: "border-transparent bg-[var(--status-info-soft)] text-[var(--status-info)]",
        success: "border-transparent bg-[var(--status-success-soft)] text-[var(--status-success)]",
        warning: "border-transparent bg-[var(--status-warning-soft)] text-[var(--status-warning)]",
        destructive:
          "border-transparent bg-[var(--status-danger-soft)] text-[var(--status-danger)]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const ICONS = {
  default: Info,
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  destructive: AlertCircle,
} as const;

export interface AlertProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof alertVariants> {
  readonly title?: string;
}

export function Alert({ className, variant = "default", title, children, ...props }: AlertProps) {
  const Icon = ICONS[variant ?? "default"];
  return (
    <div role="alert" className={cn(alertVariants({ variant }), className)} {...props}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="flex flex-1 flex-col gap-1">
        {title ? <p className="font-medium leading-snug">{title}</p> : null}
        <div className="text-[13px] opacity-95">{children}</div>
      </div>
    </div>
  );
}
