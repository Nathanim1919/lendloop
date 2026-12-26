import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { AdminPage } from "@/components/admin-page";

export const metadata: Metadata = { title: "Admin | LendLoop" };

export default function Page() {
  return (
    <SignedIn>
      <AdminPage />
    </SignedIn>
  );
}
