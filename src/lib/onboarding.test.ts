import { describe, expect, it } from 'vitest';
import {
  currentStep,
  doneCount,
  guideVisibility,
  isClubSettingKey,
  isReady,
  onboardingSteps,
  parseOnboardingState,
  type OnboardingFacts
} from './onboarding';

const empty: OnboardingFacts = {
  clubSaved: false,
  trainings: 0,
  members: 0,
  otherStaff: 0,
  attendance: 0
};
const complete: OnboardingFacts = {
  clubSaved: true,
  trainings: 3,
  members: 40,
  otherStaff: 2,
  attendance: 120
};

describe('parseOnboardingState', () => {
  it('keeps known fields only', () => {
    expect(
      parseOnboardingState({
        startedAt: '2027-01-01T10:00:00.000Z',
        dismissedAt: 'not a date',
        clubConfirmed: true,
        modulesSeen: 'yes',
        other: 1
      })
    ).toEqual({ startedAt: '2027-01-01T10:00:00.000Z', clubConfirmed: true });
  });

  it('treats a missing or odd value as empty', () => {
    expect(parseOnboardingState(undefined)).toEqual({});
    expect(parseOnboardingState('x')).toEqual({});
    expect(parseOnboardingState([1])).toEqual({});
  });
});

describe('isClubSettingKey', () => {
  it('counts the club settings and the language', () => {
    expect(isClubSettingKey('club.name')).toBe(true);
    expect(isClubSettingKey('locale.default')).toBe(true);
    expect(isClubSettingKey('trial.inactiveDays')).toBe(false);
    expect(isClubSettingKey('onboarding')).toBe(false);
  });
});

describe('onboardingSteps', () => {
  it('has every step open for a new club', () => {
    const steps = onboardingSteps(empty, {});
    expect(steps.map((s) => s.id)).toEqual([
      'club',
      'trainings',
      'members',
      'team',
      'attendance',
      'modules'
    ]);
    expect(doneCount(steps)).toBe(0);
    expect(currentStep(steps)).toBe('club');
    expect(steps.find((s) => s.id === 'modules')?.optional).toBe(true);
  });

  it('marks steps done from the data', () => {
    const steps = onboardingSteps({ ...empty, trainings: 2, members: 5 }, {});
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(['trainings', 'members']);
    expect(currentStep(steps)).toBe('club');
  });

  it('takes the club settings as they are when confirmed', () => {
    const steps = onboardingSteps({ ...empty, trainings: 1 }, { clubConfirmed: true });
    expect(currentStep(steps)).toBe('members');
  });

  it('is ready without the optional modules', () => {
    const steps = onboardingSteps(complete, {});
    expect(isReady(steps)).toBe(true);
    expect(currentStep(steps)).toBe('modules');
    expect(currentStep(onboardingSteps(complete, { modulesSeen: true }))).toBeNull();
  });
});

describe('guideVisibility', () => {
  const show = (over: Partial<Parameters<typeof guideVisibility>[0]>) =>
    guideVisibility({ state: {}, facts: empty, demo: false, forced: false, ...over });

  it('shows the guide on a fresh instance', () => {
    expect(show({})).toBe('guide');
  });

  it('never surprises a club that is already in use', () => {
    expect(show({ facts: { ...empty, attendance: 10 } })).toBe('hidden');
    expect(show({ facts: complete })).toBe('hidden');
  });

  it('stays once started, also after the first check-in', () => {
    const state = { startedAt: '2027-01-01T10:00:00Z' };
    expect(show({ state, facts: { ...empty, attendance: 1 } })).toBe('guide');
  });

  it('says ready once a started guide is done', () => {
    expect(show({ state: { startedAt: '2027-01-01T10:00:00Z' }, facts: complete })).toBe('ready');
  });

  it('stays hidden once dismissed, unless asked for', () => {
    const state = { startedAt: '2027-01-01T10:00:00Z', dismissedAt: '2027-01-02T10:00:00Z' };
    expect(show({ state })).toBe('hidden');
    expect(show({ state, forced: true })).toBe('guide');
    expect(show({ facts: complete, forced: true })).toBe('guide');
  });

  it('never shows in the demo', () => {
    expect(show({ demo: true })).toBe('hidden');
    expect(show({ demo: true, forced: true })).toBe('hidden');
  });
});
