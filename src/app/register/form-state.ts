export type RegisterFormState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<
    Record<"name" | "email" | "password" | "confirmPassword" | "role", string>
  >;
  values?: { name: string; email: string; role: string };
};

export const initialRegisterState: RegisterFormState = { status: "idle" };
