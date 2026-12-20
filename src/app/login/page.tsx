import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/server/auth/current-user";
import { dashboardPathForRole } from "@/lib/auth/dashboard-path";
import { AuthLayout } from "@/components/auth/auth-layout";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = { title: "Sign in — StudyNest" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) {
    redirect(dashboardPathForRole(user.role));
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to continue your learning.">
      <LoginForm />
    </AuthLayout>
  );
}
