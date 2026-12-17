import { RedstoneCommon } from "@redstone-finance/utils";
import { CantonClient } from "../client/CantonClient";
import { CapsRoundPointer } from "../utils/capsule-utils";
import { ChoiceInput } from "./CantonContractAdapter";
import { CapsDefinitionPluginCantonContractAdapter } from "./CapsDefinitionPluginCantonContractAdapter";
import { CapsRoundPointerCantonContractAdapter } from "./CapsRoundPointerCantonContractAdapter";

interface ArchiverArgument {
  definition: string;
  keptRounds: string;
  keepPeriod: { microseconds: string };
}

export abstract class CapsArchiverCantonContractAdapter extends CapsDefinitionPluginCantonContractAdapter<ArchiverArgument> {
  private readonly roundPointerAdapter: CapsRoundPointerCantonContractAdapter;

  protected constructor(
    client: CantonClient,
    packageId: string,
    templateName: string,
    operatorPartyId: string,
    intervalMs: number,
    definition: string,
    private readonly archiveChoice: string,
    private readonly archivedName: string
  ) {
    super(client, packageId, templateName, operatorPartyId, intervalMs, definition);

    this.roundPointerAdapter = new CapsRoundPointerCantonContractAdapter(
      client,
      operatorPartyId,
      definition
    );
  }

  protected async execute() {
    const [archiver, roundPointer] = await Promise.all([
      this.fetchPluginContract(),
      this.roundPointerAdapter.readRoundPointer(),
    ]);
    const { keptRounds, keepPeriod } = archiver.createArgument;
    const { latest, staleIds } = await this.readStaleIds(
      roundPointer,
      Number(keptRounds),
      RedstoneCommon.microsecsToMs(Number(keepPeriod.microseconds))
    );

    if (!RedstoneCommon.isDefined(latest) || staleIds.length === 0) {
      return undefined;
    }

    const { metadata } = await this.exerciseChoices(
      this.operatorPartyId,
      [this.makeRetireChoice(archiver.contractId, latest, staleIds)],
      this.getInterfaceId()
    );

    this.logger.log(`Archived ${RedstoneCommon.getNS(staleIds.length, this.archivedName)}`);

    return metadata.paidTrafficCost;
  }

  protected makeRetireChoice(contractId: string, latest: string, staleIds: string[]) {
    return <ChoiceInput>{
      choice: this.archiveChoice,
      contractId,
      argument: {
        actor: this.operatorPartyId,
        latest,
        [`${this.archivedName}s`]: staleIds,
      },
    };
  }

  protected abstract readStaleIds(
    roundPointer: CapsRoundPointer,
    keptRounds: number,
    keepPeriodMs: number
  ): Promise<{ latest?: string; staleIds: string[] }>;
}
