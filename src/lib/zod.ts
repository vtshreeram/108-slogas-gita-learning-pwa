import { z } from "zod";

// Zod probes `Function("")` to decide whether it may compile validators; under the Content-Security-Policy
// (no 'unsafe-eval') that probe is a violation. The app validates small objects, so the plain path is fine.
// Browser code imports `z` from here so the setting is in place before anything is parsed.
z.config({ jitless: true });

export { z };
