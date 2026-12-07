import _ from "lodash";
import {
  assert,
  getNS,
  resolvePromises,
  retry,
  type RetryConfig,
  sleep,
  stringify,
} from "../common";
import { AgreementExecutor } from "./AgreementExecutor";
import { Executor } from "./Executor";
import { FnBox } from "./FnBox";

type Unagreed<R> = { [UNAGREED]: R[] };

const UNAGREED = Symbol("unagreed");
const DEADLINE = Symbol("deadline");

export abstract class WaitAfterAgreementExecutor<R> extends AgreementExecutor<R | Unagreed<R>> {
  constructor(
    quorumNumber: number,
    timeoutMs: number | undefined,
    private readonly waitAfterAgreementMs: number,
    private readonly retryConfig: Omit<RetryConfig, "fn">,
    shouldResolveUnagreedToUndefined = true
  ) {
    super(quorumNumber, timeoutMs, shouldResolveUnagreedToUndefined);
  }

  protected abstract isHigher(result: R, other: R): boolean;

  protected abstract getMedian(results: R[]): R;

  override async execute(functions: FnBox<R>[]) {
    let attempt = 0;

    return await retry({
      ...this.retryConfig,
      fn: () => this.executeAttempt(functions, ++attempt === this.retryConfig.maxRetries),
      logger: this.logger.debug.bind(this.logger),
    })();
  }

  override aggregate(results: R[], totalLength: number) {
    if (totalLength <= this.quorumNumber) {
      return (super.aggregate(results, totalLength) as R | undefined) ?? { [UNAGREED]: results };
    }

    return this.getHighestAgreement(results, totalLength) ?? { [UNAGREED]: results };
  }

  override verifySettlements(successfulResults: R[], errorResults: unknown[], totalLength: number) {
    if (errorResults.length === totalLength) {
      throw new AggregateError(errorResults, `All ${getNS(totalLength, "call")} failed`);
    }

    return super.verifySettlements(successfulResults, errorResults, totalLength);
  }

  protected isSame(left: R, right: R) {
    return _.isEqual(this.voteKey(left), this.voteKey(right));
  }

  private async executeAttempt(functions: FnBox<R>[], isLastAttempt: boolean) {
    const result = await this.executeWithWaitAfterAgreement(functions);
    if (!WaitAfterAgreementExecutor.isUnagreed(result)) {
      return result;
    }
    assert(isLastAttempt, `No agreement: ${stringify(result[UNAGREED])}`);

    return this.getMedian(result[UNAGREED]);
  }

  private async executeWithWaitAfterAgreement(functions: FnBox<R>[]) {
    if (this.waitAfterAgreementMs <= 0) {
      return await super.execute(functions);
    }

    const calls = Executor.getPromises(functions, this.timeoutMs);
    const result = await super.execute(
      calls.map((call, index) => ({ fn: () => call, index, name: functions[index].name }))
    );
    if (calls.length <= this.quorumNumber) {
      return result;
    }

    const deadline = sleep(this.waitAfterAgreementMs).then(() => DEADLINE);
    const { values } = await resolvePromises(calls.map((call) => Promise.race([call, deadline])));

    return this.aggregate(values.filter((value) => value !== DEADLINE) as R[], calls.length);
  }

  private getHighestAgreement(results: R[], totalLength: number) {
    const quorum = this.getQuorum(totalLength);
    const agreed = results.filter(
      (result) => results.filter((other) => this.isSame(result, other)).length >= quorum
    );

    return agreed.length > 0
      ? agreed.reduce((higher, result) => (this.isHigher(result, higher) ? result : higher))
      : undefined;
  }

  private static isUnagreed<R>(result: R | Unagreed<R>): result is Unagreed<R> {
    return _.isObject(result) && UNAGREED in result;
  }
}
