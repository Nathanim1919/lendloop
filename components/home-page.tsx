"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS } from "@/lib/format";
import { useToday } from "@/lib/hooks";
import { SignIn, useAccount } from "./account";
import { HomeActionsSkeleton, PublicToolsSkeleton } from "./skeletons";
import { Empty, primaryButton, secondaryButton } from "./ui";

export function HomeActions() {
  const { status } = useAccount();
  if (status === "signed-out") return <SignIn />;
  if (status !== "ready") return <HomeActionsSkeleton />;
  return (
    <div className="flex flex-wrap gap-3">
      <Link href="/tools" className={primaryButton}>
        Find a tool
      </Link>
      <Link href="/tools/new" className={secondaryButton}>
        Lend a tool
      </Link>
    </div>
  );
}

export function AvailableTools() {
  const today = useToday();
  const tools = useQuery(api.tools.listPublic, today ? { today } : "skip");
  if (!tools) return <PublicToolsSkeleton />;
  if (tools.length === 0) return <Empty title="No tools are available right now." />;
  return (
    <ul className="grid gap-x-8 sm:grid-cols-2">
      {tools.map((tool, index) => (
        <li key={index} className="flex justify-between gap-4 border-b border-line py-3">
          <span className="min-w-0 font-medium break-words">{tool.name}</span>
          <span className="shrink-0 text-muted">{CATEGORY_LABELS[tool.category]}</span>
        </li>
      ))}
    </ul>
  );
}
