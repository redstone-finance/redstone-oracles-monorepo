import { stringify, stringifyError, timeoutOrResult } from "../common";
import { isTraceEnabled, loggerFactory } from "../logger";
import { ExecutionAbortedError } from "./ExecutionAbortedError";
import { FnBox } from "./FnBox";

const logger = loggerFactory("executor");
const NEVER_ABORTS = () => false;

export abstract class Executor<R> {
  protected readonly logger = logger;

  static inDelegateOrder<R>(functions: FnBox<R>[]) {
    return functions[0]?.delegate?.order?.(functions) ?? functions;
  }

  static getPromises<R>(functions: FnBox<R>[], timeoutMs?: number) {
    const result = functions
      .filter((func) => this.isEligibleBox(func) && !func.delegate?.isQuarantined?.(func))
      .map((func) => this.execFn(func, timeoutMs));

    if (!result.length) {
      throw new Error("All functions are quarantined. Cannot execute them!");
    }

    return result;
  }

  static async execFn<R>(func: FnBox<R>, timeoutMs?: number) {
    const { prefix, message, suffix } = this.makeLogData(func);

    if (func.delegate?.isQuarantined?.(func)) {
      throw new Error(`${prefix} tried to execute quarantined function... ${suffix}`);
    }

    const start = performance.now();
    try {
      const result = await timeoutOrResult(
        func.fn(func.shouldAbort ?? NEVER_ABORTS),
        timeoutMs,
        "timed out"
      );
      const durationMs = performance.now() - start;
      if (isTraceEnabled()) {
        logger.trace(`${message("returns", durationMs)}: ${stringify(result)}${suffix}`);
      }
      func.delegate?.didSucceed?.(func, result, durationMs);

      return result;
    } catch (error) {
      const durationMs = performance.now() - start;
      if (error instanceof ExecutionAbortedError) {
        logger.debug(`${message("aborted", durationMs)}: ${error.message}${suffix}`);

        throw error;
      }
      logger.warn(`${message("failed", durationMs)}: ${stringifyError(error)}${suffix}`);
      func.delegate?.didFail?.(func, error, durationMs);

      throw error;
    }
  }

  protected static isEligibleBox<R>({ description, isEligible }: FnBox<R>) {
    return !description || !isEligible || isEligible(description);
  }

  private static makeLogData<R>(func: FnBox<R>) {
    const prefix = `[${func.name}] Promise #${func.index}`;
    const suffix = func.description ? ` (${func.description})` : "";
    const message = (result: string, durationMs: number) =>
      `${prefix} ${result} in ${durationMs.toFixed(1)} [ms]`;

    return { prefix, message, suffix };
  }

  abstract execute(functions: FnBox<R>[]): Promise<R>;
}

/** TODO: Possible extensions
 * implement config overrides for methods
 * implement quorumRatio/Number as functions
 * change getModes to return single element (max or sth)
 * RaceExecutor can inherit from ParallelExecutor
 * Promise batching
 */
