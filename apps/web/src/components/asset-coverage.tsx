import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { formatMinor, type AssetOwnership } from "@itam/shared";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Section } from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { useFeature } from "~/lib/features";
import { CONTRACT_STATE_TONES, contractStateText } from "~/routes/_app/contracts";

const BILLING_SUFFIX = { monthly: "/month", yearly: "/year", one_time: " once" } as const;

/**
 * Contracts that cover this asset and license seats it holds. Hidden when both
 * modules are off or there is nothing, except that leased or rented gear with
 * no lease linked asks for one.
 */
export function AssetCoverage({ assetId, ownership = "owned" }: { assetId: Id<"assets">; ownership?: AssetOwnership }) {
  const contractsOn = useFeature("contracts");
  const licensesOn = useFeature("licenses");
  const contracts = useQuery(api.contracts.forAsset, contractsOn ? { assetId } : "skip");
  const licenses = useQuery(api.licenses.forHolder, licensesOn ? { assetId } : "skip");
  const contractRows = contracts?.contracts ?? [];
  const licenseRows = licenses?.licenses ?? [];
  const wantsLease = contractsOn && contracts !== undefined && (ownership === "leased" || ownership === "rented");
  const missingLease = wantsLease && !contractRows.some((contract) => contract.kind === "lease");
  if (contractRows.length === 0 && licenseRows.length === 0 && !missingLease) return null;
  return (
    <Section title="Contracts and licenses">
      <ul className="flex flex-col divide-y rounded-lg border text-sm">
        {contractRows.map((contract) => (
          <li key={contract.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <Link to="/contracts/$contractId" params={{ contractId: contract.id }} className="text-primary hover:underline">
              {contract.name}
            </Link>
            <span className="flex flex-wrap items-center gap-2">
              {contract.kind === "lease" && contract.costMinor !== null && contract.currency ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatMinor(contract.costMinor, contract.currency)}
                  {contract.billing ? BILLING_SUFFIX[contract.billing] : ""}
                </span>
              ) : null}
              <ToneBadge tone={CONTRACT_STATE_TONES[contract.state]}>
                {contractStateText(contract.state, contract.decisionDay, contract.daysToDecision, contract.endDay)}
              </ToneBadge>
            </span>
          </li>
        ))}
        {missingLease ? (
          <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="text-muted-foreground">No lease linked. Add this asset to its lease contract to track the end date and cost.</span>
            <Link to="/contracts" className="text-primary hover:underline">
              Go to contracts
            </Link>
          </li>
        ) : null}
        {licenseRows.map((license) => (
          <li key={license.seatId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <Link to="/licenses/$licenseId" params={{ licenseId: license.licenseId }} className="text-primary hover:underline">
              {license.name}
            </Link>
            <span className="text-xs text-muted-foreground">License seat</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
