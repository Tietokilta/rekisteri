import type { IncomingMessage, ServerResponse } from "node:http";

// adapter-node generates this module at build time.
export function handler(req: IncomingMessage, res: ServerResponse): Promise<void>;
