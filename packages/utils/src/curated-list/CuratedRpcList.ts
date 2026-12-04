import { z } from "zod";
import { assert, getFromEnv, minToMs, secToMs, setUnrefInterval, TimerId } from "../common";
import { loggerFactory, RedstoneLogger } from "../logger";
import { weightedRandom } from "../math";
import { Eligibility } from "../multi-executor/FnBox";
import { NetworkId } from "../NetworkId";

type Score = {
  callsCount: number;
  errorsCount: number;
  inQuarantine: boolean;
  quarantineCounter: number;
};

type ScoreReport = {
  error: boolean;
};

const CuratedRpcListConfigSchema = z.object({
  resetQuarantineInterval: z
    .number()
    .default(() =>
      getFromEnv("RPC_CURATED_LIST_RESET_QUARANTINE_INTERVAL", z.number().default(minToMs(1)))
    ),
  evaluationInterval: z
    .number()
    .default(() =>
      getFromEnv("RPC_CURATED_LIST_EVALUATION_INTERVAL", z.number().default(secToMs(30)))
    ),
  maxErrorRate: z
    .number()
    .min(0)
    .max(1)
    .default(() =>
      getFromEnv(
        "RPC_CURATED_LIST_MAX_ERROR_RATE",
        z.number().default(0.15) // 15%
      )
    ),
  extendedLogs: z
    .boolean()
    .default(() => getFromEnv("RPC_CURATED_LIST_EXTENDED_LOGS", z.boolean().default(false))),
  rpcIdentifiers: z.string().array().min(1),
  minimalProvidersCount: z.number(),
});

export type CuratedRpcListConfig = z.input<typeof CuratedRpcListConfigSchema>;

export type RpcIdentifier = string;

export class CuratedRpcList {
  config: Required<CuratedRpcListConfig>;
  state: { [rpcIdentifier: RpcIdentifier]: Score } = {};
  logger: RedstoneLogger;

  freeFromQuarantineTimer?: TimerId;
  evaluationTimer?: TimerId;

  constructor(config: CuratedRpcListConfig, networkId: NetworkId) {
    this.config = CuratedRpcListConfigSchema.parse(config);
    assert(
      this.config.minimalProvidersCount <= this.config.rpcIdentifiers.length,
      `A minimalProvidersCount can't be bigger than supplied rpcs list length`
    );
    this.logger = loggerFactory(`curated-rpc-list-${networkId}`);

    for (const rpc of config.rpcIdentifiers) {
      assert(
        !this.state[rpc],
        `You have passed duplicated rpc identifier=${rpc} to curated rpc list`
      );
      this.state[rpc] = {
        callsCount: 0,
        errorsCount: 0,
        inQuarantine: false,
        quarantineCounter: 0,
      };
    }
  }

  private updateFreeFromQuarantineTimer() {
    if (this.getProvidersInQuarantine().length === 0) {
      clearInterval(this.freeFromQuarantineTimer);
      this.freeFromQuarantineTimer = undefined;

      return;
    }

    this.freeFromQuarantineTimer ??= setUnrefInterval(
      () => this.freeOneRpcFromQuarantine(),
      this.config.resetQuarantineInterval
    );
  }

  private updateEvaluationTimer() {
    if (this.getCalledProviders().length === 0) {
      clearInterval(this.evaluationTimer);
      this.evaluationTimer = undefined;

      return;
    }

    this.evaluationTimer ??= setUnrefInterval(() => {
      this.config.rpcIdentifiers.map((rpc) => this.evaluateRpcScore(rpc));
    }, this.config.evaluationInterval);
  }

  scoreRpc(rpc: RpcIdentifier, score: ScoreReport) {
    this.state[rpc].callsCount += 1;
    this.state[rpc].errorsCount += score.error ? 1 : 0;

    this.updateEvaluationTimer();
  }

  evaluateRpcScore(rpc: RpcIdentifier) {
    const stats = this.state[rpc];
    const errorRate = stats.errorsCount / stats.callsCount;
    if (errorRate > this.config.maxErrorRate) {
      stats.inQuarantine = true;
      stats.quarantineCounter += 1;
      const index = this.config.rpcIdentifiers.indexOf(rpc);
      this.logger[this.config.extendedLogs ? "info" : "debug"](
        `Sending provider with identifier=${rpc} to quarantine; errorRate=${errorRate.toFixed(
          2
        )}; index: ${index}`,
        { errorRate, rpc, index, quarantined: true }
      );

      this.updateFreeFromQuarantineTimer();
    }
    stats.callsCount = 0;
    stats.errorsCount = 0;

    this.updateEvaluationTimer();
  }

  getBestProviders(isEligible: Eligibility = () => true): RpcIdentifier[] {
    const healthyProviders = Object.entries(this.state)
      .filter(([rpc, { inQuarantine }]) => !inQuarantine && isEligible(rpc))
      .map(([rpc]) => rpc);
    const minimalEligibleCount = Math.min(
      this.config.minimalProvidersCount,
      this.config.rpcIdentifiers.filter(isEligible).length
    );

    if (healthyProviders.length < minimalEligibleCount) {
      this.logger.debug(
        `Not enough healthy eligible providers, have to release one from quarantine`
      );

      this.freeOneRpcFromQuarantine(isEligible);

      return this.getBestProviders(isEligible);
    }

    return healthyProviders;
  }

  freeOneRpcFromQuarantine(isEligible: Eligibility = () => true) {
    const providersInQuarantine = this.getProvidersInQuarantine(isEligible);

    const weights = providersInQuarantine.map((v) => 1 / v[1].quarantineCounter);

    const index = weightedRandom(weights);

    if (index >= 0) {
      providersInQuarantine[index][1].inQuarantine = false;

      const rpc = providersInQuarantine[index][0];
      const rpcIndex = this.config.rpcIdentifiers.indexOf(rpc);
      this.logger[this.config.extendedLogs ? "info" : "debug"](
        `Releasing provider identifier=${rpc} from quarantine`,
        {
          rpc,
          index: rpcIndex,
          quarantined: false,
        }
      );

      this.updateFreeFromQuarantineTimer();
    }
  }

  private getProvidersInQuarantine(isEligible: Eligibility = () => true) {
    return Object.entries(this.state).filter(
      ([rpc, { inQuarantine }]) => inQuarantine && isEligible(rpc)
    );
  }

  private getCalledProviders() {
    return Object.entries(this.state).filter(([_, { callsCount }]) => callsCount > 0);
  }
}
