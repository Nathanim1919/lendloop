import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@/lib/format";

export type Listing = NonNullable<FunctionReturnType<typeof api.tools.get>>;

export function ToolFacts({ tool }: { tool: Listing }) {
  return (
    <p className="text-sm text-muted">
      {CATEGORY_LABELS[tool.category]}, {CONDITION_LABELS[tool.condition].toLowerCase()}
    </p>
  );
}

export function OwnerName({ tool }: { tool: Listing }) {
  return (
    <p className="text-sm">
      {tool.isMine ? "Your tool" : tool.owner.name}
      {tool.owner.isTrustedLender && (
        <span className="ml-2 font-medium text-accent">✓ Trusted Lender</span>
      )}
    </p>
  );
}
