import type { Metadata } from "next";
import AdminWithdrawals from "@/components/admin/AdminWithdrawals";

export const metadata: Metadata = {
  title: "Wallet & Withdrawals — Admin Sanctuary",
  description: "Check company wallet balance and disburse funds via WeFlexfy.",
};

export default function AdminWithdrawalsPage() {
  return <AdminWithdrawals />;
}
