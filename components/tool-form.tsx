"use client";

import type { FormEvent } from "react";
import {
  DESCRIPTION_MAX,
  NAME_MAX,
  NAME_MIN,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
} from "@/convex/lib/toolOptions";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/format";
import { useTask } from "@/lib/hooks";
import { ErrorNote, field, primaryButton } from "./ui";

export type ToolInput = {
  name: string;
  category: (typeof TOOL_CATEGORIES)[number];
  condition: (typeof TOOL_CONDITIONS)[number];
  description: string;
};

export function ToolForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: ToolInput;
  submitLabel: string;
  onSubmit: (input: ToolInput) => Promise<unknown>;
}) {
  const { run, pending, error } = useTask();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    // Convex checks every value again, so these casts are not trusted there.
    void run(() =>
      onSubmit({
        name: String(data.get("name")),
        category: data.get("category") as ToolInput["category"],
        condition: data.get("condition") as ToolInput["condition"],
        description: String(data.get("description")),
      }),
    );
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-5">
      <label className="block font-medium">
        Name
        <input
          name="name"
          required
          minLength={NAME_MIN}
          maxLength={NAME_MAX}
          defaultValue={initial?.name}
          placeholder="Cordless drill"
          className={field}
        />
      </label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block font-medium">
          Category
          <select name="category" defaultValue={initial?.category} className={field}>
            {TOOL_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {CATEGORY_LABELS[category]}
              </option>
            ))}
          </select>
        </label>
        <label className="block font-medium">
          Condition
          <select name="condition" defaultValue={initial?.condition ?? "good"} className={field}>
            {TOOL_CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block font-medium">
        Description <span className="font-normal text-muted">(optional)</span>
        <textarea
          name="description"
          rows={4}
          maxLength={DESCRIPTION_MAX}
          defaultValue={initial?.description}
          placeholder="What comes with it, and anything a neighbor should know"
          className={field}
        />
      </label>
      <ErrorNote>{error}</ErrorNote>
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
