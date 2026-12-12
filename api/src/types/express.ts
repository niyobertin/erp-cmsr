// Request fields added by our middleware. Imported once (by app.ts) so the augmentation is always loaded.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth from the database on every request. */
      user?: {
        id: string;
        username: string;
        roleId: string | null;
        roleName: string | null;
        /** The user's company (tenant); null until they create or join an organisation. */
        companyId: string | null;
        /** Branches the user is assigned to (UserBranch) that belong to their company. */
        branchIds: string[];
        /** Branch from the access token, if still allowed; otherwise the first allowed branch or ''. */
        activeBranchId: string;
      };
      /** Set by branchScope: the branch every service query must filter by. */
      branchId?: string;
      /** Set by requireInitializedDevice: the branch's initialized VSDC device. */
      deviceId?: string;
      /** Set by requireOpenShift: the OPEN cash shift of the device, when there is one. */
      shiftId?: string;
      /** Set by audit(). */
      auditContext?: {
        userId: string | undefined;
        entity?: string;
        ip: string | undefined;
        reason: string | undefined;
      };
    }
  }
}

export {};
