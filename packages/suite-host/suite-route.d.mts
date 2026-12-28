import type { IncomingMessage } from "node:http";
export interface SuiteTransport {
  suiteOrigin: string;
  invoke(message: unknown): Promise<unknown>;
  close(): void;
}
export const planPath: string;
export function workSettings(
  host: SuiteTransport | undefined,
  req: IncomingMessage,
): { site: string | null } | null;
export function planRequest(
  host: SuiteTransport,
  req: IncomingMessage,
  read: () => unknown,
): Promise<{ status: number; headers: Record<string, string>; body?: unknown }>;
