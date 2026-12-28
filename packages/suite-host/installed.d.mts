import type { SuiteTransport } from "./suite-route.mjs";
export function installedSuite(
  edition: "core" | "lite",
  version: string,
  root: string,
): SuiteTransport | undefined;
