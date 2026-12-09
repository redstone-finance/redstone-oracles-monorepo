import { Aptos, AptosConfig, InputViewFunctionData, Network, TypeTagU64 } from "@aptos-labs/ts-sdk";
import { readFileSync } from "fs";
import http2 from "http2";
import { AddressInfo } from "net";
import path from "path";
import tls from "tls";

const CERTS_DIR = path.join(__dirname, "test-certs");
const VIEW_RESULT = ["1"];
const SLOW_RESPONSE_MS = 300;
const GOAWAY_RECEIVED_MS = 50;
// With its ABI given, a view call is a single POST, without reading the module first.
const VIEW_PAYLOAD: InputViewFunctionData = {
  function: "0x1::price_adapter::read_price",
  abi: { typeParameters: [], parameters: [], returnTypes: [new TypeTagU64()] },
};

// A GOAWAY while a request is in flight (as some RPCs send every hour or so) must not crash the
// process on the next request: http2-wrapper is patched to stop picking such a session.
describe("Aptos client after an HTTP/2 GOAWAY", () => {
  const cert = readFileSync(path.join(CERTS_DIR, "server.crt"), "utf8");
  const server = http2.createSecureServer({
    key: readFileSync(path.join(CERTS_DIR, "server.key")),
    cert,
  });
  const sessions = new Set<http2.ServerHttp2Session>();
  const defaultCaCertificates = tls.getCACertificates("default");
  let requestCount = 0;
  let aptos: Aptos;

  beforeAll(async () => {
    server.on("session", (session: http2.ServerHttp2Session) => {
      sessions.add(session);
      session.once("close", () => sessions.delete(session));
    });
    server.on("stream", (stream: http2.ServerHttp2Stream) => {
      stream.resume();
      const reply = () => {
        if (!stream.destroyed) {
          stream.respond({ ":status": 200, "content-type": "application/json" });
          stream.end(JSON.stringify(VIEW_RESULT));
        }
      };
      // The second request: GOAWAY, then the answer to it a bit later.
      if (++requestCount === 2) {
        stream.session?.goaway(http2.constants.NGHTTP2_NO_ERROR, stream.id);
        setTimeout(reply, SLOW_RESPONSE_MS);
      } else {
        reply();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));

    // the server's certificate is self-signed
    tls.setDefaultCACertificates([...defaultCaCertificates, cert]);
    const { port } = server.address() as AddressInfo;
    aptos = new Aptos(
      new AptosConfig({ network: Network.CUSTOM, fullnode: `https://localhost:${port}/v1` })
    );
  });

  afterAll(async () => {
    tls.setDefaultCACertificates(defaultCaCertificates);
    // the client keeps its sessions open
    sessions.forEach((session) => session.destroy());
    await new Promise((resolve) => server.close(resolve));
  });

  it("should answer a view call sent after the GOAWAY and the one in flight", async () => {
    await aptos.view({ payload: VIEW_PAYLOAD });
    const inFlight = aptos.view({ payload: VIEW_PAYLOAD });
    await new Promise((resolve) => setTimeout(resolve, GOAWAY_RECEIVED_MS));

    const afterGoaway = await aptos.view({ payload: VIEW_PAYLOAD });

    expect(afterGoaway).toEqual(VIEW_RESULT);
    expect(await inFlight).toEqual(VIEW_RESULT);
  });
});
