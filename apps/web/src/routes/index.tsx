import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ThemeToggle } from "~/components/theme-toggle";
import { Button } from "~/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    if (context.hostResolution.kind === "company") {
      if (context.isAuthenticated) {
        throw redirect({ to: "/dashboard" });
      }
      throw redirect({ to: "/sign-in", search: { company: context.hostResolution.slug } });
    }
    if (context.hostResolution.kind === "platform") {
      throw redirect({ to: "/platform" });
    }
  },
  component: MarketingPage,
});

const features = [
  {
    title: "A person approves every asset",
    body: "Intune and Datto can suggest a device. They do not create it, assign it, or retire it when the source goes quiet.",
  },
  {
    title: "Entra groups are the roles",
    body: "Company users sign in with Microsoft. No mapped security group means no access. Email and password stay off that path.",
  },
  {
    title: "Custody is a signature, not a guess",
    body: "The Intune primary user is a suggestion. The handoff finishes when the assignee acknowledges the device.",
  },
  {
    title: "Counts do not invent stock",
    body: "A field count records what was scanned. Unknown codes stay unresolved until someone approves a change.",
  },
];

function MarketingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <p className="font-mono text-xs tracking-[0.22em] text-primary uppercase">ITAM</p>
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <Button asChild variant="ghost">
            <Link to="/sign-in" search={{ company: "" }}>
              Company sign-in
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link to="/start">Start a company</Link>
          </Button>
        </nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-6 py-16 lg:grid-cols-[1.2fr_0.8fr] lg:items-end">
          <div>
            <p className="font-mono text-xs tracking-[0.18em] text-muted-foreground uppercase">
              Asset operations for one company at a time
            </p>
            <h1 className="mt-4 max-w-xl text-5xl font-semibold tracking-tight text-balance">
              Tagged devices and stock, with a human on every custody change.
            </h1>
            <p className="mt-5 max-w-lg text-lg leading-7 text-muted-foreground">
              Stand up a company on its own subdomain. The first person from that Microsoft directory
              becomes the admin until you map Entra groups.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild>
                <Link to="/start">Get a subdomain</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/sign-in" search={{ company: "" }}>
                  Sign in to an existing company
                </Link>
              </Button>
            </div>
          </div>
          <aside className="rounded-2xl bg-sidebar px-6 py-7 text-sidebar-foreground">
            <p className="font-mono text-xs tracking-[0.16em] text-sidebar-primary uppercase">What stays true</p>
            <ul className="mt-5 flex flex-col gap-4 text-sm leading-6 text-sidebar-foreground/85">
              <li>Five tickets in 90 days opens a review. It does not retire the asset.</li>
              <li>Archive is soft. The tag stays unique inside the company.</li>
              <li>A count sync never creates an asset, a stock item, or a location.</li>
            </ul>
          </aside>
        </section>
        <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-20 sm:grid-cols-2">
          {features.map((feature) => (
            <Card key={feature.title}>
              <CardHeader>
                <CardTitle>{feature.title}</CardTitle>
                <CardDescription>{feature.body}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl items-center justify-between px-6 py-8 text-xs text-muted-foreground">
        <p>Each company keeps its own directory, branding, and records.</p>
        <Link to="/platform/sign-in" className="underline">
          Operator
        </Link>
      </footer>
    </div>
  );
}
