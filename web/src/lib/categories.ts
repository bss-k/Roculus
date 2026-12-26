import type { Category, Violation } from "../api/client";

export const CATEGORY_LABELS: Record<Category, string> = {
  remote: "Malicious remote call",
  movement: "Possible movement hack",
  combat: "Possible combat hack",
  other: "Other",
};

// What a violation was about: the remote that was called, or the kind of behaviour.
export const subject = (v: Violation) => v.remote ?? CATEGORY_LABELS[v.category];
