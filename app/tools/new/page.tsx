import type { Metadata } from "next";
import { SignedIn } from "@/components/account";
import { ToolFormSkeleton } from "@/components/skeletons";
import { NewToolPage } from "@/components/tool-page";

export const metadata: Metadata = { title: "Lend a tool | LendLoop" };

export default function Page() {
  return (
    <SignedIn loading={<ToolFormSkeleton title="Lend a tool" />}>
      <NewToolPage />
    </SignedIn>
  );
}
