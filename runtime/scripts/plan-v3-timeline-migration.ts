#!/usr/bin/env bun
import { planLegacyTimeline } from '../src/session-import/legacy-timeline-plan.js';

const args = process.argv.slice(2);
const usage = 'Usage: bun runtime/scripts/plan-v3-timeline-migration.ts --source <offline-v3.sqlite>';
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (args.length !== 2 || args[0] !== '--source') {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    const plan = planLegacyTimeline(args[1]!);
    console.log(JSON.stringify(plan, null, 2));
    if (plan.blockers.length) process.exitCode = 2;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
