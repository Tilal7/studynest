export type LoginFormState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"email" | "password", string>>;
  values?: { email: string };
};

export const initialLoginState: LoginFormState = { status: "idle" };
