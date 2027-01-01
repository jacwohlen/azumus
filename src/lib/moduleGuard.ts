import { error } from '@sveltejs/kit';
import { moduleOn, type ModuleId } from './modules';

/**
 * For the +layout.ts of a module's routes: not found while the club has the
 * module switched off. Waits for the parent layouts, which load the
 * settings (and with them `moduleConfig`).
 */
export async function requireModule(parent: () => Promise<unknown>, id: ModuleId): Promise<void> {
  await parent();
  if (!moduleOn(id)) error(404, 'Not found');
}
