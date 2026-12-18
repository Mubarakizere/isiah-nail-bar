import { Metadata } from "next";
import { Suspense } from "react";
import LoginClient from "@/components/auth/LoginClient";
import SanctuaryLoader from "@/components/ui/SanctuaryLoader";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Sign In | Isaiah Nail Bar Kigali",
  description: "Sign in to access your appointments and bespoke nail sanctuary rituals.",
};

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <SanctuaryLoader
          variant="page"
          fullScreen
          eyebrow="Client Sanctuary Portal"
          title="Accessing your sanctuary"
          subtitle="Preparing secure sign-in…"
        />
      }
    >
      <LoginClient />
    </Suspense>
  );
}

