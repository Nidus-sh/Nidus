import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Circle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";

const STEPS = {
  location: { title: "Add your first location", detail: "An office, a storeroom or a site.", to: "/locations", action: "Add a location" },
  category: {
    title: "Set up your categories",
    detail: "Start from templates for laptops, switches, printers and more.",
    to: "/categories/templates",
    action: "Browse templates",
  },
  asset: { title: "Add your first asset", detail: "Type it in, scan it, or import a spreadsheet.", to: "/assets/new", action: "Add an asset" },
  teammate: { title: "Invite a teammate", detail: "Give the rest of IT their own sign-in.", to: "/admin/users", action: "Invite someone" },
} as const;

/** The getting started checklist for a company that signed itself up (#99, Convex `onboarding.ts`). */
export function OnboardingChecklist() {
  const checklist = useQuery(api.onboarding.checklist, {});
  const dismiss = useMutation(api.onboarding.dismiss);
  if (!checklist) return null;
  const done = checklist.steps.filter((step) => step.done).length;
  const hide = () => void dismiss({}).catch((error: unknown) => toast.error(readConvexError(error, "Could not hide the checklist.")));

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle>{checklist.allDone ? "You are all set" : "Get started"}</CardTitle>
          <CardDescription>
            {checklist.allDone ? "Your company is up and running." : `${done} of ${checklist.steps.length} done.`}
          </CardDescription>
        </div>
        <Button type="button" size="icon" variant="ghost" className="-my-1 size-7 shrink-0" aria-label="Hide the checklist" onClick={hide}>
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col divide-y rounded-lg border">
          {checklist.steps.map((step) => {
            const copy = STEPS[step.key];
            return (
              <li key={step.key} className="flex items-center gap-3 p-3 text-sm">
                {step.done ? (
                  <CheckCircle2 aria-hidden className="size-5 shrink-0 text-primary" />
                ) : (
                  <Circle aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={step.done ? "font-medium text-muted-foreground line-through" : "font-medium"}>
                    {copy.title}
                    <span className="sr-only">{step.done ? " (done)" : " (to do)"}</span>
                  </p>
                  {step.done ? null : <p className="text-muted-foreground">{copy.detail}</p>}
                </div>
                {step.done ? null : (
                  <Button asChild size="sm" variant="outline">
                    <Link to={copy.to}>{copy.action}</Link>
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
        {checklist.allDone ? (
          <Button type="button" variant="outline" className="mt-3" onClick={hide}>
            Done, hide this
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
