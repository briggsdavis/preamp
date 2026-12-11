import type { MutationCtx, QueryCtx } from "./_generated/server"
import { requireAccess } from "./access"

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  return (await requireAccess(ctx)).user._id
}
