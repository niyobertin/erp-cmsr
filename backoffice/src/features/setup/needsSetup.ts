import { PERMISSIONS, type CurrentUserDto } from '@cmsr/shared';

const SKIP_KEY = 'cmsr.setupSkipped';

/** True when the user has no branch that exists yet, i.e. there is nowhere to work. */
export function hasNoWorkingBranch(user: CurrentUserDto | null): boolean {
  return Boolean(user) && !user!.branches.some((branch) => branch.name !== null);
}

/** First-run setup applies to users who can manage settings and have no working branch. */
export function needsSetup(user: CurrentUserDto | null): boolean {
  return hasNoWorkingBranch(user) && user!.permissions.includes(PERMISSIONS.SETTINGS_MANAGE);
}

/** A self-registered user (no role, no branch) must create their organisation before anything else. */
export function needsOrganisation(user: CurrentUserDto | null): boolean {
  return Boolean(user) && user!.roleId === null && user!.branchIds.length === 0;
}

/** "Skip setup for now" lasts for this browser tab session only. */
export const setupSkip = {
  isSkipped: () => sessionStorage.getItem(SKIP_KEY) === '1',
  skip: () => sessionStorage.setItem(SKIP_KEY, '1'),
};
