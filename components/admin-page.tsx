"use client";

import { useState, type ReactNode } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { LoanStatus } from "@/convex/lib/loans";
import { formatRange, loanStatusText } from "@/lib/format";
import { useTask, useToday } from "@/lib/hooks";
import { useAccount } from "./account";
import {
  AdminListingsSkeleton,
  AdminLoansSkeleton,
  AdminPeopleSkeleton,
} from "./skeletons";
import type { Listing } from "./tool-details";
import {
  ConfirmButton,
  Empty,
  ErrorNote,
  field,
  LoadMore,
  rowBox,
  secondaryButton,
  Status,
} from "./ui";

const PAGE = { initialNumItems: 20 };
const row = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4";

const STATUS_LABELS: Record<LoanStatus, string> = {
  approved: "Approved, earliest due first",
  pending: "Waiting for approval",
  returned: "Returned",
  declined: "Declined",
  cancelled: "Cancelled",
};

export function AdminPage() {
  const account = useAccount();
  if (account.status !== "ready" || account.me.role !== "admin") {
    return <Empty title="This page is for admins." />;
  }
  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-semibold">Admin</h1>
      <Loans />
      <Listings />
      <People />
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Loans() {
  const today = useToday();
  const [show, setShow] = useState<LoanStatus>("approved");
  const { results, status, loadMore } = usePaginatedQuery(
    api.admin.listLoans,
    { status: show },
    PAGE,
  );
  return (
    <Section title="Loans">
      <label className="mb-4 block max-w-xs font-medium">
        Show
        <select
          value={show}
          onChange={(event) => setShow(event.target.value as LoanStatus)}
          className={field}
        >
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {status === "LoadingFirstPage" || !today ? (
        <AdminLoansSkeleton />
      ) : results.length === 0 ? (
        <Empty title="No loans with this status." />
      ) : (
        <ul className={rowBox}>
          {results.map((loan) => (
            <li key={loan._id} className={row}>
              <div className="min-w-0">
                <p className="font-medium break-words">{loan.toolName}</p>
                <p className="text-sm text-muted">
                  {loan.lenderName} to {loan.borrowerName}, {formatRange(loan, today)}
                </p>
              </div>
              <Status {...loanStatusText(loan, today)} />
            </li>
          ))}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(20)} />
    </Section>
  );
}

function Listings() {
  const { results, status, loadMore } = usePaginatedQuery(api.tools.list, {}, PAGE);
  return (
    <Section title="Listings">
      {status === "LoadingFirstPage" ? (
        <AdminListingsSkeleton />
      ) : results.length === 0 ? (
        <Empty title="No tools are listed." />
      ) : (
        <ul className={rowBox}>
          {results.map((tool) => (
            <ListingRow key={tool._id} tool={tool} />
          ))}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(20)} />
    </Section>
  );
}

function ListingRow({ tool }: { tool: Listing }) {
  const remove = useMutation(api.tools.remove);
  const { run, pending, error } = useTask();
  return (
    <li className={row}>
      <div className="min-w-0">
        <p className="font-medium break-words">{tool.name}</p>
        <p className="text-sm text-muted">{tool.owner.name}</p>
      </div>
      <ConfirmButton
        label="Remove"
        confirmLabel="Remove this listing"
        aria-label={`Remove ${tool.name}`}
        disabled={pending}
        onConfirm={() => void run(() => remove({ toolId: tool._id }))}
      />
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function People() {
  const { results, status, loadMore } = usePaginatedQuery(api.admin.listUsers, {}, PAGE);
  return (
    <Section title="People">
      {status === "LoadingFirstPage" ? (
        <AdminPeopleSkeleton />
      ) : (
        <ul className={rowBox}>
          {results.map((person) => (
            <PersonRow key={person._id} person={person} />
          ))}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(20)} />
    </Section>
  );
}

function PersonRow({
  person,
}: {
  person: FunctionReturnType<typeof api.admin.listUsers>["page"][number];
}) {
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const { run, pending, error } = useTask();
  return (
    <li className={row}>
      <div className="min-w-0">
        <p className="font-medium break-words">
          {person.name}
          {person.isTrustedLender && (
            <span className="ml-2 text-sm text-accent">✓ Trusted Lender</span>
          )}
        </p>
        <p className="text-sm text-muted break-all">{person.email}</p>
      </div>
      <button
        type="button"
        disabled={pending}
        className={secondaryButton}
        onClick={() =>
          void run(() =>
            setTrusted({ userId: person._id, isTrustedLender: !person.isTrustedLender }),
          )
        }
      >
        {person.isTrustedLender ? "Remove trusted mark" : "Mark as trusted"}
      </button>
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}
