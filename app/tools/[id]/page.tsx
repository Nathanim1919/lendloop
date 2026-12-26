import type { Metadata } from "next";
import { Suspense } from "react";
import { SignedIn } from "@/components/account";
import { ToolPageSkeleton } from "@/components/skeletons";
import { ToolPage } from "@/components/tool-page";

export const metadata: Metadata = { title: "Tool | LendLoop" };

export default function Page() {
  // The tool's address is only known when someone visits, so this part waits.
  return (
    <Suspense fallback={<ToolPageSkeleton />}>
      <SignedIn loading={<ToolPageSkeleton />}>
        <ToolPage />
      </SignedIn>
    </Suspense>
  );
}
