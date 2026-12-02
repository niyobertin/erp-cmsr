import { type CurrentUserDto } from '@cmsr/shared';
/** True when the user has no branch that exists yet, i.e. there is nowhere to work. */
export declare function hasNoWorkingBranch(user: CurrentUserDto | null): boolean;
/** First-run setup applies to users who can manage settings and have no working branch. */
export declare function needsSetup(user: CurrentUserDto | null): boolean;
/** A self-registered user (no role, no branch) must create their organisation before anything else. */
export declare function needsOrganisation(user: CurrentUserDto | null): boolean;
/** "Skip setup for now" lasts for this browser tab session only. */
export declare const setupSkip: {
    isSkipped: () => boolean;
    skip: () => void;
};
