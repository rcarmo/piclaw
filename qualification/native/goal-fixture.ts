import * as hostGoalService from "../../runtime/durable-engine/src/host-goal-service.js";

/** Native Goal qualification uses the Core-owned service directly. Installed
 * add-on bytes are intentionally neither required nor loaded. */
export const goalFixture = hostGoalService;
export function installGoalFixture(_dir?: string) {
  return goalFixture;
}
