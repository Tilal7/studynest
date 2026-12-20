"use client";

import { useActionState } from "react";
import Link from "next/link";
import { loginAction } from "@/app/login/actions";
import { initialLoginState } from "@/app/login/form-state";
import { TextField } from "./text-field";
import { PasswordField } from "./password-field";
import { FormError } from "./form-error";
import { SubmitButton } from "./submit-button";

export function LoginForm() {
  const [state, formAction] = useActionState(loginAction, initialLoginState);

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormError message={state.message} />
      <TextField
        name="email"
        label="Email address"
        type="email"
        autoComplete="email"
        error={state.fieldErrors?.email}
        defaultValue={state.values?.email}
      />
      <PasswordField
        name="password"
        label="Password"
        autoComplete="current-password"
        error={state.fieldErrors?.password}
      />
      <SubmitButton pendingLabel="Signing in…">Sign in</SubmitButton>
      <p className="text-center text-sm text-ink-muted">
        New to StudyNest?{" "}
        <Link href="/register" className="font-medium text-forest hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
