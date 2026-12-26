import type { Metadata } from "next";
import { Suspense } from "react";
import { SignedIn } from "@/components/account";
import { EditToolPage } from "@/components/tool-page";
import { Loading } from "@/components/ui";

export const metadata: Metadata = { title: "Edit tool | LendLoop" };

export default function Page() {
  // The tool's address is only known when someone visits, so this part waits.
  return (
    <Suspense fallback={<Loading />}>
      <SignedIn>
        <EditToolPage />
      </SignedIn>
    </Suspense>
  );
}
