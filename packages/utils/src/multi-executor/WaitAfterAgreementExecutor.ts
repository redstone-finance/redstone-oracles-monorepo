import { resolvePromises, sleep } from "../common";
import { AgreementExecutor } from "./AgreementExecutor";
import { Executor } from "./Executor";
import { FnBox } from "./FnBox";

const DEADLINE = Symbol("deadline");

export class WaitAfterAgreementExecutor<R> extends AgreementExecutor<R> {
  constructor(
    quorumNumber: number,
    timeoutMs: number | undefined,
    shouldResolveUnagreedToUndefined: boolean,
    private readonly waitAfterAgreementMs: number
  ) {
    super(quorumNumber, timeoutMs, shouldResolveUnagreedToUndefined);
  }

  override async execute(functions: FnBox<R>[]) {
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
}
