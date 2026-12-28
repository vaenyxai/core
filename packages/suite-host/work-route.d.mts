import type { IncomingMessage } from "node:http";

export interface WorkHost {
  dispatch(ticket: string, body: unknown): Promise<Record<string, unknown>>;
  close(): void;
}
export const workPath: "/v1/work/openai/app-server";
export function workRequest(
  host: WorkHost,
  req: IncomingMessage,
  body: unknown,
): Promise<Record<string, unknown>>;
