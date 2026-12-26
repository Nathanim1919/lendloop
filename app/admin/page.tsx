import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { AdminPageSkeleton } from "@/components/skeletons";
import { AdminPage } from "@/components/admin-page";

export const metadata: Metadata = { title: "Admin | LendLoop" };

export default function Page() {
  return (
    <SignedIn loading={<AdminPageSkeleton />}>
      <AdminPage />
    </SignedIn>
  );
}
