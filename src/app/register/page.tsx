import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/server/auth/current-user";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import { AuthLayout } from "@/components/auth/auth-layout";
import { RegisterForm } from "@/components/auth/register-form";

export const metadata: Metadata = { title: "Create an account — StudyNest" };

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(dashboardPathForRole(user.role));
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join as a student or an instructor."
    >
      <RegisterForm />
    </AuthLayout>
  );
}
