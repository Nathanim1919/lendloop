import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { DashboardPage } from "@/components/dashboard-page";

export const metadata: Metadata = { title: "Dashboard | LendLoop" };

export default function Page() {
  return (
    <SignedIn>
      <DashboardPage />
    </SignedIn>
  );
}
