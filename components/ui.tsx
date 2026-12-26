"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import type { StatusText, Tone } from "@/lib/format";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md px-4 font-medium disabled:opacity-60";
export const primaryButton = `${BUTTON} bg-accent text-on-accent hover:opacity-90`;
export const secondaryButton = `${BUTTON} border border-line bg-surface hover:border-muted`;
export const field = "mt-1 w-full rounded-md border border-line bg-surface px-3 py-2.5";

const TONES: Record<Tone, string> = {
  good: "bg-accent-soft text-accent",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  neutral: "border border-line text-muted",
};

export function Status({ text, tone }: StatusText) {
  return (
    <span className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${TONES[tone]}`}>
      {text}
    </span>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <p role="status" className="py-8 text-muted">
      {children}
    </p>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-5 py-8">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-muted">{children}</div>}
    </div>
  );
}

/** Asks once more before something that cannot be undone. */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  ...props
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={secondaryButton} {...props} onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap gap-2">
      <button
        type="button"
        autoFocus
        className={`${secondaryButton} text-danger`}
        {...props}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      <button type="button" className={secondaryButton} onClick={() => setAsking(false)}>
        Keep it
      </button>
    </span>
  );
}

export function LoadMore({
  status,
  onClick,
}: {
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  onClick: () => void;
}) {
  if (status !== "CanLoadMore" && status !== "LoadingMore") return null;
  return (
    <button
      type="button"
      className={`${secondaryButton} mt-4`}
      disabled={status === "LoadingMore"}
      onClick={onClick}
    >
      {status === "LoadingMore" ? "Loading…" : "Show more"}
    </button>
  );
}
