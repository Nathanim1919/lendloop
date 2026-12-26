"use client";

import { useState } from "react";
import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { TOOL_CATEGORIES } from "@/convex/lib/toolOptions";
import { availability, CATEGORY_LABELS } from "@/lib/format";
import { useToday } from "@/lib/hooks";
import { DayStrip } from "./day-strip";
import { ToolCardSkeleton, ToolGridSkeleton } from "./skeletons";
import { OwnerName, ToolFacts } from "./tool-details";
import { Empty, field, LoadMore, primaryButton, Status } from "./ui";

type Category = (typeof TOOL_CATEGORIES)[number];

export function ToolsPage() {
  const today = useToday();
  const [category, setCategory] = useState<Category | "">("");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.list,
    { toBorrow: true, ...(category && { category }) },
    { initialNumItems: 24 },
  );

  const shown =
    today && onlyAvailable
      ? results.filter((tool) => availability(tool.booked, today).tone === "good")
      : results;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Tools to borrow</h1>
        <Link href="/tools/new" className={primaryButton}>
          Lend a tool
        </Link>
      </div>

      <div className="my-6 flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="w-56 font-medium">
          Category
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as Category | "")}
            className={field}
          >
            <option value="">All categories</option>
            {TOOL_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={onlyAvailable}
            onChange={(event) => setOnlyAvailable(event.target.checked)}
            className="size-5 accent-accent"
          />
          Available today
        </label>
      </div>

      {status === "LoadingFirstPage" || !today ? (
        <ToolGridSkeleton />
      ) : shown.length === 0 ? (
        <Empty title={results.length === 0 ? "No neighbors have listed tools here yet." : "Nothing is available today."}>
          {results.length === 0
            ? "Your own tools are on your dashboard, under My listings."
            : "Untick the filter to see tools you can book for later."}
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((tool) => (
            <li
              key={tool._id}
              className="relative flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 hover:border-muted"
            >
              <div>
                <h2 className="text-lg font-semibold break-words">
                  <Link href={`/tools/${tool._id}`} className="after:absolute after:inset-0">
                    {tool.name}
                  </Link>
                </h2>
                <ToolFacts tool={tool} />
              </div>
              <OwnerName tool={tool} />
              <div className="mt-auto space-y-3">
                <Status {...availability(tool.booked, today)} />
                <DayStrip booked={tool.booked} today={today} />
              </div>
            </li>
          ))}
          {status === "LoadingMore" &&
            [0, 1, 2].map((index) => <ToolCardSkeleton key={index} index={index} />)}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(24)} />
    </>
  );
}
