import { assertThenReturnOrFail, stringifyError } from "../../src/common";

describe("stringifyError", () => {
  it("returns string errors unchanged", () => {
    const message = "Could not confirm transaction abc for BTC";

    expect(stringifyError(message)).toBe(message);
  });

  it("is idempotent for already-stringified errors", () => {
    const once = stringifyError(new Error("boom"));

    expect(stringifyError(once)).toBe(once);
  });

  it("skips the cause when the message already contains it", () => {
    const cause = new TypeError("Cannot convert undefined or null to object");
    const error = new Error(`getAmountOut failed error=${stringifyError(cause)}`, { cause });

    expect(stringifyError(error, true)).toBe(
      "getAmountOut failed error=Cannot convert undefined or null to object"
    );
  });

  it("keeps the cause when the message does not contain it", () => {
    const error = new Error("getAmountOut failed", { cause: new Error("boom") });

    expect(stringifyError(error, true)).toBe("getAmountOut failed cause: boom");
  });

  it("keeps the message of a non-ethers error with an ethers error code", () => {
    // like gRPC's RpcError (@protobuf-ts/runtime-rpc): a string code, no reason or shortMessage
    const error = Object.assign(new Error("Transaction is too large"), {
      name: "RpcError",
      code: "INVALID_ARGUMENT",
    });

    expect(stringifyError(error, true)).toBe(
      '[Ethers 5.7 Error][code: "INVALID_ARGUMENT"][message: "Transaction is too large"]'
    );
  });

  it("keeps both the props and the message of an ethers-5-like provider error", () => {
    // like rpc-providers' Ethers5LikeError: code, url and method, no reason
    const error = Object.assign(new Error("insufficient funds for gas * price + value"), {
      code: "INSUFFICIENT_FUNDS",
      url: "https://rpc.example",
      method: "send",
    });

    expect(stringifyError(error, true)).toBe(
      '[Ethers 5.7 Error][code: "INSUFFICIENT_FUNDS"][url: "https://rpc.example"][method: "send"]' +
        '[message: "insufficient funds for gas * price + value"]'
    );
  });

  it("formats ethers 5 errors by their props", () => {
    const error = Object.assign(new Error("invalid BigNumber value (argument=...)"), {
      reason: "invalid BigNumber value",
      code: "INVALID_ARGUMENT",
    });

    expect(stringifyError(error, true)).toBe(
      '[Ethers 5.7 Error][code: "INVALID_ARGUMENT"][reason: "invalid BigNumber value"]'
    );
  });
});

describe("assertThenReturnOrFail", () => {
  it("should return the value when there are no errors", () => {
    const value = "test value";
    const result = assertThenReturnOrFail(value, [], "Test error message", true);
    expect(result).toBe(value);
  });

  it("should throw an AggregateError when there are errors and failOnError is true", () => {
    const errors = [new Error("First error"), new Error("Second error")];
    const errMsg = "Aggregate error message";

    expect(() => {
      assertThenReturnOrFail("test value", errors, errMsg, true);
    }).toThrow(AggregateError);

    try {
      assertThenReturnOrFail("test value", errors, errMsg, true);
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).message).toBe(errMsg);
      expect((error as AggregateError).errors).toEqual(errors);
    }
  });

  it("should return the value when there are errors and failOnError is false", () => {
    const errors = [new Error("First error")];
    const errMsg = "Aggregate error message";

    const result = assertThenReturnOrFail("test value", errors, errMsg, false);

    expect(result).toBe("test value");
  });
});
