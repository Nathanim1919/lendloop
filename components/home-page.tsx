"use client";

import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { TOOL_CATEGORIES } from "@/convex/lib/toolOptions";
import { availability, CATEGORY_LABELS } from "@/lib/format";
import { useToday } from "@/lib/hooks";
import { SignIn, useAccount } from "./account";
import { HomeActionsSkeleton, PublicToolsSkeleton } from "./skeletons";
import { Empty, primaryButton, secondaryButton } from "./ui";

type Category = (typeof TOOL_CATEGORIES)[number];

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

const row =
  "flex w-full justify-between gap-4 border-b border-line py-3 text-left underline-offset-4 hover:underline";

function RowText({ name, category }: { name: string; category: Category }) {
  return (
    <>
      <span className="min-w-0 font-medium break-words">{name}</span>
      <span className="shrink-0 text-muted">{CATEGORY_LABELS[category]}</span>
    </>
  );
}

export function AvailableTools() {
  const { status } = useAccount();
  if (status === "ready") return <NeighborList />;
  if (status === "signed-out") return <VisitorList />;
  return <PublicToolsSkeleton />;
}

/** Visitors get only names and categories, so a row can only offer to sign in. */
function VisitorList() {
  const today = useToday();
  const tools = useQuery(api.tools.listPublic, today ? { today } : "skip");
  if (!tools) return <PublicToolsSkeleton />;
  if (tools.length === 0) return <Empty title="No tools are available right now." />;
  return (
    <ul className="grid gap-x-8 sm:grid-cols-2">
      {tools.map((tool, index) => (
        <li key={index}>
          <SignInButton mode="modal">
            <button type="button" className={`${row} cursor-pointer`}>
              <RowText {...tool} />
              <span className="sr-only">, sign in to see it</span>
            </button>
          </SignInButton>
        </li>
      ))}
    </ul>
  );
}

/** Signed-in people see tools they can borrow, and each one opens its page. */
function NeighborList() {
  const today = useToday();
  const { results, status } = usePaginatedQuery(
    api.tools.list,
    { toBorrow: true },
    { initialNumItems: 24 },
  );
  if (!today || status === "LoadingFirstPage") return <PublicToolsSkeleton />;
  const tools = results.filter((tool) => availability(tool.booked, today).tone === "good");
  if (tools.length === 0) {
    return <Empty title="Your neighbors have no tools available today." />;
  }
  return (
    <ul className="grid gap-x-8 sm:grid-cols-2">
      {tools.map((tool) => (
        <li key={tool._id}>
          <Link href={`/tools/${tool._id}`} className={row}>
            <RowText name={tool.name} category={tool.category} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
