"use client";

import { useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dayIn, type Day } from "@/convex/lib/dates";
import { errorMessage } from "./format";

function everyMinute(onChange: () => void) {
  const timer = setInterval(onChange, 60_000);
  return () => clearInterval(timer);
}

/** Today in the neighborhood. Undefined until known; changes at midnight. */
export function useToday(): Day | undefined {
  const timeZone = useQuery(api.settings.timeZone);
  return useSyncExternalStore(
    everyMinute,
    () => (timeZone ? dayIn(timeZone, Date.now()) : undefined),
    () => undefined,
  );
}

/** Runs one action at a time and keeps its error to show beside the button. */
export function useTask() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<unknown>) {
    if (pending) return false;
    setPending(true);
    setError(null);
    try {
      await task();
      return true;
    } catch (caught) {
      setError(errorMessage(caught));
      return false;
    } finally {
      setPending(false);
    }
  }

  return { run, pending, error };
}
