import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { MODULE_IDS, MODULE_ROUTES, moduleOfPath, modulesFrom, parseModulesOff } from './modules';
import de from './i18n/locales/de.json';
import en from './i18n/locales/en.json';

describe('modulesFrom', () => {
  it('has every module on without a row', () => {
    expect(Object.values(modulesFrom(undefined)).every(Boolean)).toBe(true);
    expect(Object.values(modulesFrom(null)).every(Boolean)).toBe(true);
  });

  it('switches off the listed modules', () => {
    const on = modulesFrom(['medals', 'assistant']);
    expect(on.medals).toBe(false);
    expect(on.assistant).toBe(false);
    expect(on.grades).toBe(true);
    expect(on.trainingPlan).toBe(true);
  });

  it('switches off a module whose requirement is off', () => {
    expect(modulesFrom(['grades']).exams).toBe(false);
  });

  it('ignores unknown ids and non-arrays', () => {
    expect(parseModulesOff(['grades', 'nope', 3, 'grades'])).toEqual(['grades']);
    expect(parseModulesOff('grades')).toEqual([]);
  });
});

describe('module routes', () => {
  it('finds the module of a path', () => {
    expect(moduleOfPath('/dashboard/exams')).toBe('exams');
    expect(moduleOfPath('/dashboard/exams/12/sheet')).toBe('exams');
    expect(moduleOfPath('/dashboard/examsx')).toBeNull();
    expect(moduleOfPath('/dashboard/trainings')).toBeNull();
  });

  it('guards every module route with requireModule', () => {
    for (const [path, id] of Object.entries(MODULE_ROUTES)) {
      const file = `src/routes${path}/+layout.ts`;
      expect(existsSync(file), file).toBe(true);
      expect(readFileSync(file, 'utf8')).toContain(`requireModule(parent, '${id}')`);
    }
  });
});

describe('module texts', () => {
  it('has a title and description per module in both languages', () => {
    for (const messages of [de, en]) {
      const m = messages.page.settings.modules as Record<string, unknown>;
      for (const id of MODULE_IDS) {
        const entry = m[id] as { title?: string; description?: string } | undefined;
        expect(entry?.title, id).toBeTruthy();
        expect(entry?.description, id).toBeTruthy();
      }
    }
  });
});
