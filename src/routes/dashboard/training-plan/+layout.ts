import { requireModule } from '#lib/moduleGuard.ts';
import type { LayoutLoad } from './$types';

// Gone while the club has the module switched off (src/lib/modules.ts)
export const load: LayoutLoad = async ({ parent }) => {
  await requireModule(parent, 'trainingPlan');
};
