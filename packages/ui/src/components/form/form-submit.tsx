import { Button } from "@repo/ui/components/button";

import { useFormContext } from "./context";

export type FormSubmitProps = {
  label: string;
  submittingLabel?: string;
  isPending?: boolean;
  // oxlint-disable-next-line repo/no-unsafe-dictionary-type -- TanStack Form's form-agnostic Subscribe context exposes form values as an open record.
  hasChanged?: (values: Record<string, unknown>) => boolean;
} & Omit<
  React.ComponentProps<typeof Button>,
  "type" | "disabled" | "children" | "pending"
>;

export const FormSubmit = ({
  label,
  isPending = false,
  hasChanged,
  ...buttonProps
}: FormSubmitProps) => {
  const { Subscribe } = useFormContext();

  return (
    <Subscribe
      selector={(state) => ({
        canSubmit: state.canSubmit,
        isSubmitting: state.isSubmitting,
        values: state.values,
      })}
    >
      {({ isSubmitting, canSubmit, values }) => {
        const hasChangedValue = hasChanged ? hasChanged(values) : true;

        const disabled =
          isPending ||
          isSubmitting ||
          !canSubmit ||
          (hasChanged !== undefined && !hasChangedValue);

        return (
          <Button
            {...buttonProps}
            disabled={disabled}
            pending={isPending || isSubmitting}
            type="submit"
          >
            {label}
          </Button>
        );
      }}
    </Subscribe>
  );
};
