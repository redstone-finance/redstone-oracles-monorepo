import { RedstoneCommon } from "@redstone-finance/utils";
import z from "zod";

const KeycloakTokenProviderParamsSchema = z.object({
  url: z.url(),
  realm: z.string(),
  clientId: z.string(),
  username: z.string(),
  password: z.string(),
  walletClientId: z.string().optional(),
  walletUsername: z.string().optional(),
  walletPassword: z.string().optional(),
});

export const KeycloakClientCredentialsParamsSchema = z.strictObject({
  url: z.url(),
  realm: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
  scope: z.string().optional(),
});

export const Base64JsonSchema = z
  .string()
  .transform((s) => Buffer.from(s, "base64").toString())
  .transform((s) => JSON.parse(s) as object);

export type KeycloakTokenProviderParams = z.infer<typeof KeycloakTokenProviderParamsSchema>;

export type KeycloakClientCredentialsParams = z.infer<typeof KeycloakClientCredentialsParamsSchema>;

export type KeycloakAuthParams = KeycloakTokenProviderParams | KeycloakClientCredentialsParams;

export function isClientCredentialsParams(
  params: object
): params is KeycloakClientCredentialsParams {
  return "clientSecret" in params;
}

export function makeKeycloakParams(
  opts?: KeycloakTokenProviderParams | string
): KeycloakTokenProviderParams {
  const schema = Base64JsonSchema.pipe(KeycloakTokenProviderParamsSchema);

  const options = typeof opts === "string" ? schema.parse(opts) : opts;

  return options ?? readKeycloakParams();
}

export function encodeKeycloakParams(opts: KeycloakAuthParams = readKeycloakParams()) {
  return Buffer.from(JSON.stringify(opts)).toString("base64");
}

function readKeycloakParams(): KeycloakTokenProviderParams {
  return {
    url: RedstoneCommon.getFromEnv("KEYCLOAK_URL", z.url()),
    realm: RedstoneCommon.getFromEnv("REALM"),
    clientId: RedstoneCommon.getFromEnv("CLIENT_ID"),
    username: RedstoneCommon.getFromEnv("KEYCLOAK_USERNAME"),
    password: RedstoneCommon.getFromEnv("KEYCLOAK_PASSWORD"),
    walletClientId: RedstoneCommon.getFromEnv("WALLET_CLIENT_ID", z.string().optional()),
    walletUsername: RedstoneCommon.getFromEnv("WALLET_KEYCLOAK_USERNAME", z.string().optional()),
    walletPassword: RedstoneCommon.getFromEnv("WALLET_KEYCLOAK_PASSWORD", z.string().optional()),
  };
}
