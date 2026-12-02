import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@repo/ui/components/select";
import type { ReactNode } from "react";

import { useFieldContext } from "./context";
import { FormBase } from "./form-base";
import type { FormControlProps } from "./form-base";

export const FormSelect = ({
  children,
  ...props
}: FormControlProps & { children: ReactNode }) => {
  const field = useFieldContext<string>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;

  return (
    <FormBase {...props}>
      <Select
        aria-describedby={`${field.name}-error`}
        onValueChange={(e) => field.handleChange(e ?? "")}
        value={field.state.value}
      >
        <SelectTrigger
          aria-invalid={isInvalid}
          id={field.name}
          onBlur={field.handleBlur}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </FormBase>
  );
};
