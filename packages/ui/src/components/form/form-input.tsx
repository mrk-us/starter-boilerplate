import { Input } from "@repo/ui/components/input";
import type { ComponentProps } from "react";

import { useFieldContext } from "./context";
import { FormBase } from "./form-base";
import type { FormControlProps } from "./form-base";

type FormInputProps = FormControlProps &
  Omit<
    ComponentProps<typeof Input>,
    | "id"
    | "name"
    | "value"
    | "defaultValue"
    | "onBlur"
    | "onChange"
    | "aria-invalid"
  >;

export const FormInput = (props: FormInputProps) => {
  const field = useFieldContext<string>();
  const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
  const { label, hideLabel, description, ...inputProps } = props;

  return (
    <FormBase description={description} hideLabel={hideLabel} label={label}>
      <Input
        {...inputProps}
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
