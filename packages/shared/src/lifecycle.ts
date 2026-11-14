/**
 * Onboarding and offboarding checklists (module `lifecycle`). A template is a
 * list of steps; a checklist is one run for one person. Offboarding
 * checklists also get two built-in tasks that track live state: return the
 * assets the person holds, and free their license seats.
 */
export const LIFECYCLE_KINDS = ["onboarding", "offboarding"] as const;
export type LifecycleKind = (typeof LIFECYCLE_KINDS)[number];

export const LIFECYCLE_KIND_LABELS: Record<LifecycleKind, string> = {
  onboarding: "Onboarding",
  offboarding: "Offboarding",
};

export const LIFECYCLE_TASK_KINDS = ["manual", "return_assets", "return_receipt", "free_licenses"] as const;
export type LifecycleTaskKind = (typeof LIFECYCLE_TASK_KINDS)[number];

export const LIFECYCLE_STEP_MAX = 40;
export const LIFECYCLE_TITLE_MAX = 160;

/** Built-in offboarding tasks, added before the template's own steps. */
export function builtInOffboardingTasks(licensesOn: boolean): Array<{ kind: LifecycleTaskKind; title: string }> {
  return [
    { kind: "return_assets", title: "Collect every asset they hold" },
    { kind: "return_receipt", title: "Give them a return receipt" },
    ...(licensesOn ? [{ kind: "free_licenses" as const, title: "Free their license seats" }] : []),
  ];
}

export function checklistProgress(tasks: ReadonlyArray<{ done: boolean }>) {
  const done = tasks.filter((task) => task.done).length;
  return { done, total: tasks.length, complete: tasks.length > 0 && done === tasks.length };
}

/** How far before an offboarding checklist started a return still counts for its receipt. */
export const RETURN_RECEIPT_LOOKBACK_MS = 30 * 86_400_000;
