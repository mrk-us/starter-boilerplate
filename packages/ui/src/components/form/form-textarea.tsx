import { Textarea } from "@repo/ui/components/textarea";

import { useFieldContext } from "./context";
import { FormBase } from "./form-base";
import type { FormControlProps } from "./form-base";

export const FormTextarea = (props: FormControlProps) => {
  const field = useFieldContext<string>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;

  return (
    <FormBase {...props}>
      <Textarea
        aria-describedby={`${field.name}-error`}
        aria-invalid={isInvalid}
        id={field.name}
        name={field.name}
        onBlur={field.handleBlur}
        onChange={(e) => field.handleChange(e.target.value)}
        value={field.state.value}
      />
    </FormBase>
  );
};
