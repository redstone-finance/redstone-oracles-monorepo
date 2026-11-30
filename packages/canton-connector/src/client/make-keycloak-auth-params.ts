import { KeycloakAuthInput } from "./keycloak-token-provider";
import {
  Base64JsonSchema,
  isClientCredentialsParams,
  KeycloakClientCredentialsParamsSchema,
  makeKeycloakParams,
} from "./KeycloakTokenProviderParams";

export function makeKeycloakAuthParams(opts?: KeycloakAuthInput) {
  if (typeof opts !== "string") {
    return opts ?? makeKeycloakParams();
  }

  const decoded = Base64JsonSchema.parse(opts);

  return isClientCredentialsParams(decoded)
    ? KeycloakClientCredentialsParamsSchema.parse(decoded)
    : makeKeycloakParams(opts);
}
