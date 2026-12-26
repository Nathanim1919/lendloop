import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { DashboardPageSkeleton } from "@/components/skeletons";
import { DashboardPage } from "@/components/dashboard-page";

export const metadata: Metadata = { title: "Dashboard | LendLoop" };

export default function Page() {
  return (
    <SignedIn loading={<DashboardPageSkeleton />}>
      <DashboardPage />
    </SignedIn>
  );
}
