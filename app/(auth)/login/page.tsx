import { LoginScreen } from "@/components/auth/login-card";
import { safeNext } from "@/lib/safe-redirect";

export default function LoginPage({ searchParams }: { searchParams: { next?: string; error?: string } }) {
  return <LoginScreen next={safeNext(searchParams.next)} error={searchParams.error} />;
}
