import { MembershipEntity } from "@src/entities/membership.entity";
import type {
  TenantSessionInput,
  TenantAuthorizationInput,
} from "@src/types/database.types";
import { requireEntityManager } from "@utils/entity-manager";
import type { AppDatabase } from "@repositories/borrower.repository";
import { AppError } from "@utils/app-error";

const createTenantService = (database: AppDatabase) => {
  const session = async <T>({
    identity,
    organizationId,
    run,
  }: TenantSessionInput<T>) => {
    if (!database.configured || !database.transaction)
      throw new AppError(
        503,
        "DATABASE_UNAVAILABLE",
        "Application data is unavailable",
      );
    return database.transaction(async (db) => {
      const role = await db.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
        "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
      );
      if (!role.rows[0] || role.rows[0].rolsuper || role.rows[0].rolbypassrls)
        throw new AppError(
          503,
          "UNSAFE_DATABASE_ROLE",
          "Underwriting requires a runtime database role without row-security bypass",
        );
      await db.query(
        "SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true)",
        [identity.subject, organizationId],
      );
      return run(db);
    });
  };
  const authorized = <T>({
    identity,
    organizationId,
    allowed,
    run,
  }: TenantAuthorizationInput<T>) =>
    session({
      identity,
      organizationId,
      run: async (db) => {
        const membership = await requireEntityManager(db)
          .getRepository(MembershipEntity)
          .findOneBy({
            organizationId,
            subject: identity.subject,
            active: true,
          });
        const role = membership?.role;
        if (!role || !allowed.includes(role))
          throw new AppError(
            403,
            "FORBIDDEN",
            "You do not have permission for this organization action",
          );
        return run(db, { ...identity, organizationId, role });
      },
    });
  return { session, authorized };
};
export default createTenantService;
