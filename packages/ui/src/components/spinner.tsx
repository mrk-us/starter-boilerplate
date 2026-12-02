import { cn } from "@repo/ui/lib/utils";
import { IconLoader } from "@tabler/icons-react";

const Spinner = ({ className, ...props }: React.ComponentProps<"svg">) => (
  <IconLoader
    aria-label="Loading"
    className={cn("text-primary size-4 animate-spin", className)}
    data-slot="spinner"
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the status is the SVG icon itself, which cannot be an <output> element.
    role="status"
    {...props}
  />
);

export { Spinner };
