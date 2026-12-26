import type { Metadata } from "next";
import { Suspense } from "react";
import { SignedIn } from "@/components/account";
import { ToolFormSkeleton } from "@/components/skeletons";
import { EditToolPage } from "@/components/tool-page";

export const metadata: Metadata = { title: "Edit tool | LendLoop" };

export default function Page() {
  // The tool's address is only known when someone visits, so this part waits.
  return (
    <Suspense fallback={<ToolFormSkeleton title="Edit your tool" />}>
      <SignedIn loading={<ToolFormSkeleton title="Edit your tool" />}>
        <EditToolPage />
      </SignedIn>
    </Suspense>
  );
}
