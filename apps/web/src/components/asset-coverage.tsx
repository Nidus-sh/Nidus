import { api } from "@itam/convex/api";
import type { Id } from "@itam/convex/dataModel";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Section } from "~/components/page-kit";
import { ToneBadge } from "~/components/status-badges";
import { useFeature } from "~/lib/features";
import { CONTRACT_STATE_TONES, contractStateText } from "~/routes/_app/contracts";

/** Contracts that cover this asset and license seats it holds. Hidden when both modules are off or there is nothing. */
export function AssetCoverage({ assetId }: { assetId: Id<"assets"> }) {
  const contractsOn = useFeature("contracts");
  const licensesOn = useFeature("licenses");
  const contracts = useQuery(api.contracts.forAsset, contractsOn ? { assetId } : "skip");
  const licenses = useQuery(api.licenses.forHolder, licensesOn ? { assetId } : "skip");
  const contractRows = contracts?.contracts ?? [];
  const licenseRows = licenses?.licenses ?? [];
  if (contractRows.length === 0 && licenseRows.length === 0) return null;
  return (
    <Section title="Contracts and licenses">
      <ul className="flex flex-col divide-y rounded-lg border text-sm">
        {contractRows.map((contract) => (
          <li key={contract.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <Link to="/contracts/$contractId" params={{ contractId: contract.id }} className="text-primary hover:underline">
              {contract.name}
            </Link>
            <ToneBadge tone={CONTRACT_STATE_TONES[contract.state]}>
              {contractStateText(contract.state, contract.decisionDay, contract.daysToDecision, contract.endDay)}
            </ToneBadge>
          </li>
        ))}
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
