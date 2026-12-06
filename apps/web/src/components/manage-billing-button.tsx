import { api } from "@itam/convex/api";
import { readConvexError } from "@itam/shared";
import { useAction } from "convex/react";
import { CreditCard } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "~/components/ui/button";

/** Opens Stripe's customer portal (#98): card, invoices, cancel. */
export function ManageBillingButton({ variant = "outline", size }: { variant?: "outline" | "default"; size?: "sm" }) {
  const portal = useAction(api.stripe.portal);
  const [pending, setPending] = useState(false);
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      disabled={pending}
      onClick={() => {
        setPending(true);
        portal({})
          .then((result) => window.location.assign(result.url))
          .catch((caught: unknown) => {
            toast.error(readConvexError(caught, "Could not open billing. Try again."));
            setPending(false);
          });
      }}
    >
      <CreditCard />
      {pending ? "Opening…" : "Manage billing"}
    </Button>
  );
}
