import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { ToolsPageSkeleton } from "@/components/skeletons";
import { ToolsPage } from "@/components/tools-page";

export const metadata: Metadata = { title: "Tools | LendLoop" };

export default function Page() {
  return (
    <SignedIn loading={<ToolsPageSkeleton />}>
      <ToolsPage />
    </SignedIn>
  );
}
