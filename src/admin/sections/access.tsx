import { api } from "@convex/_generated/api"
import { useMutation, useQuery } from "convex/react"
import { useState } from "react"
import { useDialogs } from "@/admin/dialogs"
import { btn, field, label } from "@/admin/ui"

type Role = "super" | "admin"

const ROLE_LABEL: Record<Role, string> = { super: "Super admin", admin: "Admin" }

export function Access() {
  const me = useQuery(api.access.me)
  const rows = useQuery(api.access.list)
  const add = useMutation(api.access.add)
  const remove = useMutation(api.access.remove)
  const { confirmThen } = useDialogs()
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<Role>("admin")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(fn: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      await fn()
      return true
    } catch (err) {
      const data = (err as { data?: unknown }).data
      setError(typeof data === "string" ? data : "Something went wrong. Try again.")
      return false
    } finally {
      setBusy(false)
    }
  }

  if (me === undefined || rows === undefined) {
    return <p className="font-display text-2xl text-espresso/60">Loading…</p>
  }
  if (!me || me.role === "admin") {
    return <p className="text-espresso/70">You don't have access to this page.</p>
  }

  return (
    <div>
      <h1 className="font-display text-4xl text-espresso">Access</h1>
      <p className="mt-2 max-w-2xl text-espresso/70">
        Approve an email so that person can create an admin account. Super admins can also approve
        other admins.
      </p>

      <form
        className="mt-6 flex flex-wrap items-end gap-3 rounded-2xl border-2 border-sand bg-cream p-5"
        onSubmit={async (event) => {
          event.preventDefault()
          if (await run(() => add({ email, role }))) setEmail("")
        }}
      >
        <label className="block min-w-56 flex-1">
          <span className={label}>Email</span>
          <input
            type="email"
            required
            className={field}
            placeholder="name@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="block">
          <span className={label}>Role</span>
          <select
            className={field}
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
          >
            <option value="admin">Admin</option>
            <option value="super">Super admin</option>
          </select>
        </label>
        <button type="submit" className={btn.primary} disabled={busy || !email}>
          Add access
        </button>
        {error && <p className="w-full text-sm font-semibold text-brick">{error}</p>}
      </form>

      {rows.length === 0 ? (
        <p className="mt-6 rounded-2xl border-2 border-dashed border-sand p-8 text-center text-espresso/60">
          {me.role === "master" ? "No one has access yet." : "You haven't added anyone yet."}
        </p>
      ) : (
        <ul className="mt-6 divide-y-2 divide-sand rounded-2xl border-2 border-sand bg-cream">
          {rows.map((row) => (
            <li key={row._id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{row.email}</p>
                {me.role === "master" && (
                  <p className="truncate text-xs text-espresso/60">Added by {row.addedBy}</p>
                )}
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  row.role === "super" ? "bg-gold/30 text-espresso" : "bg-espresso/10 text-espresso"
                }`}
              >
                {ROLE_LABEL[row.role]}
              </span>
              {row.canRemove ? (
                <button
                  type="button"
                  className={btn.danger}
                  disabled={busy}
                  onClick={() =>
                    confirmThen(
                      `Remove access for ${row.email}? They'll be signed out.`,
                      () => void run(() => remove({ id: row._id })),
                      { message: "", title: "Remove access", confirmLabel: "Remove" },
                    )
                  }
                >
                  Remove
                </button>
              ) : (
                <span className="w-[5.5rem]" />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
