import { Metadata } from "next";
import { Suspense } from "react";
import BookingPaymentClient from "@/components/booking/BookingPaymentClient";
import SanctuaryLoader from "@/components/ui/SanctuaryLoader";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Secure Payment Terminal | Isaiah Nail Bar Kigali",
  description: "Complete your luxury nail appointment payment with MTN/Airtel MoMo or Card.",
};

export default function BookingPaymentPage() {
  return (
    <Suspense
      fallback={
        <SanctuaryLoader
          variant="page"
          tone="dark"
          fullScreen
          eyebrow="Sanctuary Payment Gateway"
          title="Connecting to payment terminal"
          subtitle="Initializing encrypted checkout…"
        />
      }
    >
      <BookingPaymentClient />
    </Suspense>
  );
}

