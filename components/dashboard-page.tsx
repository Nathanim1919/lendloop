"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Day } from "@/convex/lib/dates";
import { availability, formatRange, lastEmailText, loanStatusText } from "@/lib/format";
import { useTask, useToday } from "@/lib/hooks";
import {
  DashboardSectionsSkeleton,
  IncomingSkeleton,
  MyListingsSkeleton,
  MyRequestsSkeleton,
} from "./skeletons";
import {
  ConfirmButton,
  Empty,
  ErrorNote,
  LoadMore,
  primaryButton,
  rowBox,
  secondaryButton,
  Status,
} from "./ui";

type Loan = FunctionReturnType<typeof api.loans.listBorrowing>["page"][number];
const PAGE = { initialNumItems: 10 };

export function DashboardPage() {
  const today = useToday();
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-semibold">Dashboard</h1>
        <Link href="/tools/new" className={primaryButton}>
          Lend a tool
        </Link>
      </div>
      {today ? (
        <div className="mt-8 space-y-10">
          <Incoming today={today} />
          <LentOut today={today} />
          <MyRequests today={today} />
          <MyListings today={today} />
        </div>
      ) : (
        <DashboardSectionsSkeleton />
      )}
    </>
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

function LoanRow({
  loan,
  today,
  who,
  children,
  error,
}: {
  loan: Loan;
  today: Day;
  who: string;
  children?: ReactNode;
  error?: string | null;
}) {
  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="font-medium break-words">{loan.toolName}</p>
          <p className="text-sm text-muted">
            {who} {loan.neighborName}, {formatRange(loan, today)}
          </p>
          {loan.lastEmail && (
            <p className="text-sm text-muted">{lastEmailText(loan.lastEmail, today)}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Status {...loanStatusText(loan, today)} />
          {children}
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
    </li>
  );
}

function Incoming({ today }: { today: Day }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.loans.listLending,
    { status: "pending" },
    PAGE,
  );
  return (
    <Section title="Incoming requests">
      {status === "LoadingFirstPage" ? (
        <IncomingSkeleton />
      ) : results.length === 0 ? (
        <Empty title="No one is waiting for your answer." />
      ) : (
        <ul className={rowBox}>
          {results.map((loan) => (
            <IncomingRow key={loan._id} loan={loan} today={today} />
          ))}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(10)} />
    </Section>
  );
}

function IncomingRow({ loan, today }: { loan: Loan; today: Day }) {
  const approve = useMutation(api.loans.approve);
  const decline = useMutation(api.loans.decline);
  const { run, pending, error } = useTask();
  return (
    <LoanRow loan={loan} today={today} who="For" error={error}>
      <button
        type="button"
        disabled={pending}
        className={primaryButton}
        onClick={() => void run(() => approve({ loanId: loan._id }))}
      >
        Approve
      </button>
      <button
        type="button"
        disabled={pending}
        className={secondaryButton}
        onClick={() => void run(() => decline({ loanId: loan._id }))}
      >
        Decline
      </button>
    </LoanRow>
  );
}

function LentOut({ today }: { today: Day }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.loans.listLending,
    { status: "approved" },
    PAGE,
  );
  if (results.length === 0) return null;
  return (
    <Section title="Tools you are lending">
      <ul className={rowBox}>
        {results.map((loan) => (
          <LentRow key={loan._id} loan={loan} today={today} />
        ))}
      </ul>
      <LoadMore status={status} onClick={() => loadMore(10)} />
    </Section>
  );
}

function LentRow({ loan, today }: { loan: Loan; today: Day }) {
  const markReturned = useMutation(api.loans.markReturned);
  const { run, pending, error } = useTask();
  return (
    <LoanRow loan={loan} today={today} who="To" error={error}>
      <button
        type="button"
        disabled={pending}
        className={primaryButton}
        onClick={() => void run(() => markReturned({ loanId: loan._id }))}
      >
        Mark returned
      </button>
    </LoanRow>
  );
}

function MyRequests({ today }: { today: Day }) {
  const { results, status, loadMore } = usePaginatedQuery(api.loans.listBorrowing, {}, PAGE);
  return (
    <Section title="My requests">
      {status === "LoadingFirstPage" ? (
        <MyRequestsSkeleton />
      ) : results.length === 0 ? (
        <Empty title="You have not asked to borrow anything yet.">
          <Link href="/tools" className="underline underline-offset-4">
            Find a tool
          </Link>
        </Empty>
      ) : (
        <ul className={rowBox}>
          {results.map((loan) => (
            <RequestRow key={loan._id} loan={loan} today={today} />
          ))}
        </ul>
      )}
      <LoadMore status={status} onClick={() => loadMore(10)} />
    </Section>
  );
}

function RequestRow({ loan, today }: { loan: Loan; today: Day }) {
  const cancel = useMutation(api.loans.cancel);
  const { run, pending, error } = useTask();
  return (
    <LoanRow loan={loan} today={today} who="From" error={error}>
      {loan.status === "pending" && (
        <ConfirmButton
          label="Cancel"
          confirmLabel="Cancel this request"
          disabled={pending}
          onConfirm={() => void run(() => cancel({ loanId: loan._id }))}
        />
      )}
    </LoanRow>
  );
}

function MyListings({ today }: { today: Day }) {
  const tools = useQuery(api.tools.listMine);
  return (
    <Section title="My listings">
      {tools === undefined ? (
        <MyListingsSkeleton />
      ) : tools.length === 0 ? (
        <Empty title="You have not listed any tools.">
          <Link href="/tools/new" className="underline underline-offset-4">
            Lend your first tool
          </Link>
        </Empty>
      ) : (
        <ul className={rowBox}>
          {tools.map((tool) => (
            <li
              key={tool._id}
              className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-4"
            >
              <Link
                href={`/tools/${tool._id}`}
                className="min-w-0 font-medium break-words underline-offset-4 hover:underline"
              >
                {tool.name}
              </Link>
              <Status {...availability(tool.booked, today)} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
