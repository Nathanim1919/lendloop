"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { availability } from "@/lib/format";
import { useTask, useToday } from "@/lib/hooks";
import { DayStrip } from "./day-strip";
import { RequestForm } from "./request-form";
import { ToolFormSkeleton, ToolPageSkeleton } from "./skeletons";
import { OwnerName, ToolFacts, type Listing } from "./tool-details";
import { ToolForm } from "./tool-form";
import { ConfirmButton, Empty, ErrorNote, secondaryButton, Status } from "./ui";

function useTool() {
  const { id } = useParams<{ id: string }>();
  return useQuery(api.tools.get, { toolId: id });
}

function NotListed() {
  return (
    <Empty title="This tool is no longer listed.">
      <Link href="/tools" className="underline underline-offset-4">
        See other tools
      </Link>
    </Empty>
  );
}

export function ToolPage() {
  const tool = useTool();
  const today = useToday();
  if (tool === undefined || !today) return <ToolPageSkeleton />;
  if (tool === null) return <NotListed />;

  return (
    <div className="grid gap-10 md:grid-cols-[1fr_280px]">
      <div className="space-y-5">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold break-words">{tool.name}</h1>
          <ToolFacts tool={tool} />
          <OwnerName tool={tool} />
        </div>
        <Status {...availability(tool.booked, today)} />
        <div className="max-w-sm">
          <DayStrip booked={tool.booked} today={today} />
        </div>
        {tool.description && (
          <p className="max-w-prose whitespace-pre-line break-words">{tool.description}</p>
        )}
      </div>
      <section aria-label={tool.isMine ? "Manage this tool" : "Ask to borrow"}>
        {tool.isMine ? <OwnerActions tool={tool} /> : <RequestForm tool={tool} today={today} />}
      </section>
    </div>
  );
}

function OwnerActions({ tool }: { tool: Listing }) {
  const router = useRouter();
  const remove = useMutation(api.tools.remove);
  const { run, pending, error } = useTask();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Link href={`/tools/${tool._id}/edit`} className={secondaryButton}>
          Edit
        </Link>
        <ConfirmButton
          label="Remove"
          confirmLabel="Remove this tool"
          disabled={pending}
          onConfirm={() =>
            void run(() => remove({ toolId: tool._id })).then((ok) => {
              if (ok) router.push("/dashboard");
            })
          }
        />
      </div>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

export function EditToolPage() {
  const router = useRouter();
  const tool = useTool();
  const update = useMutation(api.tools.update);
  if (tool === undefined) return <ToolFormSkeleton title="Edit your tool" />;
  if (tool === null) return <NotListed />;
  if (!tool.isMine) return <Empty title="Only the owner can edit this tool." />;
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold">Edit your tool</h1>
      <ToolForm
        initial={tool}
        submitLabel="Save changes"
        onSubmit={async (input) => {
          await update({ toolId: tool._id, ...input });
          router.push(`/tools/${tool._id}`);
        }}
      />
    </>
  );
}

export function NewToolPage() {
  const router = useRouter();
  const create = useMutation(api.tools.create);
  return (
    <>
      <h1 className="mb-6 text-3xl font-semibold">Lend a tool</h1>
      <ToolForm
        submitLabel="List this tool"
        onSubmit={async (input) => {
          const toolId = await create(input);
          router.push(`/tools/${toolId}`);
        }}
      />
    </>
  );
}
