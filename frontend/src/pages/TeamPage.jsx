import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { Pill } from "../components/ui/Pill.jsx";
import { useToast } from "../components/ui/Toast.jsx";
import { useCreateUser, useUpdateUser, useUsers } from "../hooks/queries.js";
import { formatDate } from "../lib/format.js";

const EMPTY = { name: "", email: "", password: "", role: "rep" };

export default function TeamPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const create = useCreateUser();
  const update = useUpdateUser();
  const [form, setForm] = useState(EMPTY);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit(e) {
    e.preventDefault();
    create.mutate(form, {
      onSuccess: (u) => {
        toast.success(`${u.name} added as ${u.role}`);
        setForm(EMPTY);
      },
      onError: (err) => toast.error(err.message),
    });
  }

  function patch(u, change, message) {
    update.mutate(
      { id: u.id, patch: change },
      { onSuccess: () => toast.success(message), onError: (err) => toast.error(err.message) },
    );
  }

  function resetPassword(u) {
    const password = window.prompt(`New password for ${u.name} (8–72 characters):`);
    if (password) patch(u, { password }, `Password updated for ${u.name}`);
  }

  return (
    <>
      <PageHeader title="Team" description="Reps see and edit only their own deals, call logs and commissions. Admins see everything." />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="card overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="hidden px-4 py-3 md:table-cell">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="hidden px-4 py-3 md:table-cell">Added</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(users.data ?? []).map((u) => (
                <tr key={u.id} className={u.is_active ? "" : "opacity-50"}>
                  <td className="px-4 py-3 font-medium text-white">
                    {u.name}
                    {u.id === me.id && <span className="ml-2 text-xs text-slate-500">(you)</span>}
                    <span className="block truncate text-xs font-normal text-slate-500 md:hidden">
                      {u.is_owner ? "Access-key sign-in" : u.email}
                    </span>
                  </td>
                  <td className="hidden px-4 py-3 text-slate-400 md:table-cell">{u.is_owner ? "Access-key sign-in" : u.email}</td>
                  <td className="px-4 py-3">
                    <Pill className={u.role === "admin" ? "bg-accent/15 text-accent-2 ring-accent/40" : "text-slate-300 ring-line"}>
                      {u.role}
                    </Pill>
                    {!u.is_active && <Pill className="ml-1 text-rose-300 ring-rose-400/30">inactive</Pill>}
                  </td>
                  <td className="hidden whitespace-nowrap px-4 py-3 text-slate-500 md:table-cell">{formatDate(u.created_at)}</td>
                  <td className="px-4 py-3 text-right md:whitespace-nowrap">
                    {!u.is_owner && u.id !== me.id && (
                      <div className="flex flex-col items-end gap-1.5 md:flex-row md:justify-end">
                        <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => resetPassword(u)}>
                          Reset password
                        </button>
                        <button
                          className="btn-ghost px-2.5 py-1 text-xs"
                          onClick={() =>
                            patch(u, { role: u.role === "admin" ? "rep" : "admin" }, `${u.name} is now ${u.role === "admin" ? "a rep" : "an admin"}`)
                          }
                        >
                          Make {u.role === "admin" ? "rep" : "admin"}
                        </button>
                        <button
                          className="btn-ghost px-2.5 py-1 text-xs"
                          onClick={() => patch(u, { is_active: !u.is_active }, `${u.name} ${u.is_active ? "deactivated" : "reactivated"}`)}
                        >
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={submit} className="card h-fit space-y-3 p-5">
          <h2 className="font-semibold text-white">Add a team member</h2>
          <input className="input" placeholder="Full name" value={form.name} onChange={set("name")} required maxLength={120} />
          <input className="input" type="email" placeholder="Email" value={form.email} onChange={set("email")} required />
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder="Temporary password (8+ characters)"
            value={form.password}
            onChange={set("password")}
            required
            minLength={8}
            maxLength={72}
          />
          <select className="input" value={form.role} onChange={set("role")}>
            <option value="rep">Rep — own deals only</option>
            <option value="admin">Admin — everything</option>
          </select>
          <button className="btn-primary w-full" disabled={create.isPending}>
            {create.isPending ? "Adding…" : "Add member"}
          </button>
        </form>
      </div>
    </>
  );
}
