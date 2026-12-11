import { hotpAtStep, currentTimeStep } from "../server/security/totp.js";
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const step = currentTimeStep();
console.log(`NOW: ${hotpAtStep(SECRET, step)} | NEXT (+30s): ${hotpAtStep(SECRET, step + 1)}`);
