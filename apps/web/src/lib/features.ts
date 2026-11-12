import { api } from "@itam/convex/api";
import type { CompanyFeature } from "@itam/shared";
import { useQuery } from "convex/react";

/**
 * Company modules that are on (#86). Undefined while loading. The server
 * enforces every module; this only hides what is off.
 */
export function useCompanyModules() {
  return useQuery(api.companyModules.mine, {});
}

export function useFeature(feature: CompanyFeature): boolean | undefined {
  const modules = useCompanyModules();
  return modules === undefined ? undefined : modules.features.includes(feature);
}
