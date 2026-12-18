import { Loader2 } from "lucide-react";
import { cn } from "@/lib/frontend/cn";

export function Spinner({
  className,
  label = "Loading",
}: {
  readonly className?: string;
  readonly label?: string;
}) {
  return (
    <span role="status" aria-label={label} className="inline-flex items-center justify-center">
      <Loader2 className={cn("size-4 animate-spin text-current", className)} aria-hidden="true" />
    </span>
  );
}
