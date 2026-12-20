"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerAction } from "@/app/register/actions";
import { initialRegisterState } from "@/app/register/form-state";
import { TextField } from "./text-field";
import { PasswordField } from "./password-field";
import { RoleSelect } from "./role-select";
import { FormError } from "./form-error";
import { SubmitButton } from "./submit-button";

export function RegisterForm() {
  const [state, formAction] = useActionState(registerAction, initialRegisterState);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormError message={state.message} />
      <TextField
        name="name"
        label="Full name"
        autoComplete="name"
        error={state.fieldErrors?.name}
        defaultValue={state.values?.name}
      />
      <TextField
        name="email"
        label="Email address"
        type="email"
        autoComplete="email"
        error={state.fieldErrors?.email}
        defaultValue={state.values?.email}
      />
      <RoleSelect
        name="role"
        defaultValue={state.values?.role ?? "STUDENT"}
        error={state.fieldErrors?.role}
      />
      <PasswordField
        name="password"
        label="Password"
        autoComplete="new-password"
        error={state.fieldErrors?.password}
      />
      <PasswordField
        name="confirmPassword"
        label="Confirm password"
        autoComplete="new-password"
        error={state.fieldErrors?.confirmPassword}
      />
      <SubmitButton pendingLabel="Creating account…">Create account</SubmitButton>
      <p className="text-center text-sm text-ink-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-forest hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
