import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { ToolsPage } from "@/components/tools-page";

export const metadata: Metadata = { title: "Tools | LendLoop" };

export default function Page() {
  return (
    <SignedIn>
      <ToolsPage />
    </SignedIn>
  );
}
