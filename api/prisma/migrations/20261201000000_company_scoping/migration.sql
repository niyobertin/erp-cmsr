-- Tenant isolation: users, roles and settings belong to a company. Every API read and write is
-- scoped to the caller's company (docs/dev/tenant-isolation.md). Tax rates stay global (RRA class 04).

-- ---------- Users ----------
ALTER TABLE "User" ADD COLUMN "companyId" UUID;

-- Backfill: the company that holds most of the user's assigned branches (ties: the oldest company).
-- Assignments to other companies' branches stay in UserBranch but are ignored by the API.
UPDATE "User" u
SET "companyId" = pick."companyId"
FROM (
  SELECT DISTINCT ON (ub."userId") ub."userId", b."companyId"
  FROM "UserBranch" ub
  JOIN "Branch" b ON b."id" = ub."branchId"
  JOIN "Company" c ON c."id" = b."companyId"
  GROUP BY ub."userId", b."companyId", c."createdAt"
  ORDER BY ub."userId", count(*) DESC, c."createdAt" ASC
) pick
WHERE pick."userId" = u."id";

-- A user who created a company but no branch yet joins the first company they created (audit log).
UPDATE "User" u
SET "companyId" = created."companyId"
FROM (
  SELECT DISTINCT ON (a."userId") a."userId", c."id" AS "companyId"
  FROM "AuditLog" a
  JOIN "Company" c ON c."id"::text = a."entityId"
  WHERE a."entity" = 'Company' AND a."action" = 'CREATE'
  ORDER BY a."userId", a."at" ASC
) created
WHERE u."companyId" IS NULL AND created."userId" = u."id"::text;

CREATE INDEX "User_companyId_idx" ON "User"("companyId");
ALTER TABLE "User" ADD CONSTRAINT "User_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------- Roles ----------
ALTER TABLE "Role" ADD COLUMN "companyId" UUID;
DROP INDEX "Role_name_key";

-- Custom roles: owned by the company of most of their holders, else by the company of the user who
-- created them (audit log). Custom roles with neither stay unowned and are invisible to every company.
UPDATE "Role" r
SET "companyId" = holders."companyId"
FROM (
  SELECT DISTINCT ON (u."roleId") u."roleId", u."companyId"
  FROM "User" u
  WHERE u."roleId" IS NOT NULL AND u."companyId" IS NOT NULL
  GROUP BY u."roleId", u."companyId"
  ORDER BY u."roleId", count(*) DESC, u."companyId"
) holders
WHERE holders."roleId" = r."id" AND r."isSystem" = false;

UPDATE "Role" r
SET "companyId" = u."companyId"
FROM "AuditLog" a
JOIN "User" u ON u."id"::text = a."userId"
WHERE r."isSystem" = false AND r."companyId" IS NULL
  AND a."entity" = 'Role' AND a."action" = 'CREATE' AND a."entityId" = r."id"::text
  AND u."companyId" IS NOT NULL;

-- Roles to copy into a company: every default-role template for every company, plus any role a
-- user holds that is not their company's (a template, or another company's custom role).
CREATE TEMP TABLE role_copy ON COMMIT DROP AS
SELECT DISTINCT c."id" AS "companyId", r."id" AS src_id, r."name", r."description", r."isSystem"
FROM "Company" c CROSS JOIN "Role" r
WHERE r."isSystem" = true AND r."companyId" IS NULL
UNION
SELECT DISTINCT u."companyId", r."id", r."name", r."description", r."isSystem"
FROM "User" u JOIN "Role" r ON r."id" = u."roleId"
WHERE u."companyId" IS NOT NULL AND r."companyId" IS DISTINCT FROM u."companyId";

ALTER TABLE role_copy ADD COLUMN new_id UUID, ADD COLUMN created BOOLEAN NOT NULL DEFAULT false;

-- Reuse a same-named role the company already owns; otherwise create one copy per (company, name).
UPDATE role_copy rc SET new_id = r."id"
FROM "Role" r
WHERE r."companyId" = rc."companyId" AND r."name" = rc."name";

UPDATE role_copy rc SET new_id = g.id, created = true
FROM (SELECT "companyId", "name", gen_random_uuid() AS id FROM role_copy WHERE new_id IS NULL GROUP BY "companyId", "name") g
WHERE rc.new_id IS NULL AND rc."companyId" = g."companyId" AND rc."name" = g."name";

INSERT INTO "Role" ("id", "companyId", "name", "description", "isSystem", "createdAt", "updatedAt")
SELECT DISTINCT ON (new_id) new_id, "companyId", "name", "description", "isSystem", now(), now()
FROM role_copy WHERE created
ORDER BY new_id, "isSystem" DESC;

INSERT INTO "RolePermission" ("roleId", "permissionCode")
SELECT DISTINCT rc.new_id, rp."permissionCode"
FROM role_copy rc JOIN "RolePermission" rp ON rp."roleId" = rc.src_id
WHERE rc.created
ON CONFLICT DO NOTHING;

UPDATE "User" u SET "roleId" = rc.new_id
FROM role_copy rc
WHERE rc.src_id = u."roleId" AND rc."companyId" = u."companyId";

CREATE UNIQUE INDEX "Role_companyId_name_key" ON "Role"("companyId", "name");
-- Templates (companyId null) are unique by name; Postgres treats NULLs as distinct in the index above.
CREATE UNIQUE INDEX "Role_template_name_key" ON "Role"("name") WHERE "companyId" IS NULL;
ALTER TABLE "Role" ADD CONSTRAINT "Role_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------- Settings ----------
-- The former global values become every existing company's starting values.
ALTER TABLE "AppSetting" DROP CONSTRAINT "AppSetting_pkey";
ALTER TABLE "AppSetting" ADD COLUMN "companyId" UUID;
INSERT INTO "AppSetting" ("companyId", "key", "value", "updatedAt")
SELECT c."id", s."key", s."value", s."updatedAt"
FROM "AppSetting" s CROSS JOIN "Company" c
WHERE s."companyId" IS NULL;
DELETE FROM "AppSetting" WHERE "companyId" IS NULL;
ALTER TABLE "AppSetting" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "AppSetting" ADD CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("companyId", "key");
ALTER TABLE "AppSetting" ADD CONSTRAINT "AppSetting_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
