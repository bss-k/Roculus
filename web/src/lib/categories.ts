import type { Category, Violation } from "../api/client";

export const CATEGORY_LABELS: Record<Category, string> = {
  remote: "Remote exploit",
  movement: "Movement hack",
  combat: "Combat hack",
  other: "Other",
};

// What a violation was about: the remote that was called, or the kind of behaviour.
export const subject = (v: Violation) => v.remote ?? CATEGORY_LABELS[v.category];

// Rule codes whose own words don't explain them. Any other code is split into words: "NoClip" -> "No clip".
const RULE_LABELS = new Map([
  ["RateLimit", "Remote spam"],
  ["GlobalRateLimit", "Server-wide spam"],
  ["Schema", "Invalid data"],
  ["Check", "Action not allowed"],
  ["KickThreshold", "Kick limit reached"],
  ["MovedTooFar", "Moved too fast"],
  ["HitTooFar", "Hit from too far"],
]);

export const ruleLabel = (rule: string) =>
  RULE_LABELS.get(rule) ?? rule.replace(/([a-z\d])([A-Z])(?=[a-z])/g, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`);
