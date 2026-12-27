"use client";

import Link from "next/link";
import { SignInButton, UserButton } from "@clerk/nextjs";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { switchTheme } from "@/lib/theme";
import { useAccount } from "./account";
import { AvatarSkeleton } from "./skeletons";

const link = "inline-flex min-h-11 items-center rounded px-1 hover:underline underline-offset-4";

export function SiteHeader() {
  const account = useAccount();
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 px-4 py-2 sm:px-6">
        <Link href="/" className={`${link} mr-auto text-lg font-semibold`}>
          LendLoop
        </Link>
        {account.status === "ready" && (
          <nav aria-label="Main" className="order-last flex w-full gap-5 sm:order-none sm:w-auto">
            <Link href="/tools" className={link}>
              Tools
            </Link>
            <Link href="/dashboard" className={link}>
              Dashboard
              <WaitingCount />
            </Link>
            {account.me.role === "admin" && (
              <Link href="/admin" className={link}>
                Admin
              </Link>
            )}
          </nav>
        )}
        <ThemeButton />
        {account.status === "signed-out" && (
          <SignInButton mode="modal">
            <button type="button" className={link}>
              Sign in
            </button>
          </SignInButton>
        )}
        {account.status === "loading" && <AvatarSkeleton />}
        {account.status !== "signed-out" && account.status !== "loading" && (
          <UserButton fallback={<AvatarSkeleton />} />
        )}
      </div>
    </header>
  );
}

function ThemeButton() {
  return (
    <button
      type="button"
      onClick={switchTheme}
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
      className="inline-flex size-11 items-center justify-center rounded text-muted hover:text-foreground"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
      </svg>
    </button>
  );
}

function WaitingCount() {
  const { results, status } = usePaginatedQuery(
    api.loans.listLending,
    { status: "pending" },
    { initialNumItems: 20 },
  );
  if (results.length === 0) return null;
  return (
    <span className="ml-1.5 rounded bg-warn-soft px-1.5 text-sm font-medium text-warn">
      {results.length}
      {status === "CanLoadMore" && "+"}
      <span className="sr-only"> waiting for your answer</span>
    </span>
  );
}
