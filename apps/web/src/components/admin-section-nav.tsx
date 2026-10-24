import { Link, useRouterState } from "@tanstack/react-router";
import { ADMIN_SECTIONS } from "~/lib/navigation";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "~/components/ui/breadcrumb";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";

export function AdminSectionNav() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const current =
    ADMIN_SECTIONS.find((section) => pathname === section.to || pathname.startsWith(`${section.to}/`)) ??
    ADMIN_SECTIONS[0];

  return (
    <div className="flex flex-col gap-3">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/admin/groups">Administration</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{current.sectionLabel}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <Tabs value={current.to}>
        <TabsList className="h-auto! w-full flex-wrap justify-start gap-1">
          {ADMIN_SECTIONS.map((section) => (
            <TabsTrigger key={section.to} value={section.to} asChild className="h-8 flex-none px-3">
              <Link to={section.to} aria-current={pathname === section.to ? "page" : undefined}>
                {section.sectionLabel}
              </Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}
