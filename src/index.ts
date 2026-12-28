import { copilot } from './copilot/definition.ts';
import type { SquawkPlugin } from '@hearsay-tools/squawk/plugin';
import { devin } from './devin/definition.ts';

const setup: SquawkPlugin = (api) => {
  api.registerRunner(devin);
  api.registerRunner(copilot);
};
export default setup;
