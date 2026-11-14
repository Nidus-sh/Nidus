import { createFileRoute, notFound } from "@tanstack/react-router";
import { DocArticlePage } from "~/components/marketing/docs";
import { docPage, docPath } from "~/lib/docs";
import { apexOnly } from "~/lib/marketing-route";
import { marketingHead } from "~/lib/seo-head";

export const Route = createFileRoute("/doc/$slug")({
  beforeLoad: apexOnly,
  loader: ({ params }) => {
    const page = docPage(params.slug);
    if (!page) {
      throw notFound();
    }
    return { slug: page.slug };
  },
  head: ({ params }) => marketingHead(docPage(params.slug) ? docPath(params.slug) : "/doc"),
  component: DocRoute,
});

function DocRoute() {
  const { slug } = Route.useLoaderData();
  const page = docPage(slug);
  return page ? <DocArticlePage page={page} /> : null;
}
