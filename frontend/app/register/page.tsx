import { Metadata } from "next";
import { Suspense } from "react";
import RegisterClient from "@/components/auth/RegisterClient";
import SanctuaryLoader from "@/components/ui/SanctuaryLoader";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Create Account | Isaiah Nail Bar Kigali",
  description: "Join Isaiah Nail Bar's community of elegance and easily reserve luxury nail rituals in Kigali.",
};

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <SanctuaryLoader
          variant="page"
          fullScreen
          eyebrow="Client Sanctuary Portal"
          title="Preparing your registration"
          subtitle="Setting up your sanctuary profile…"
        />
      }
    >
      <RegisterClient />
    </Suspense>
  );
}

