// Edge Function: lets the ADMIN create and update team logins.
// Needs the service-role key, which must never be placed in browser code.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown) =>
  new Response(JSON.stringify(o), { headers: { ...cors, "Content-Type": "application/json" } });
const ROLES = ["admin", "employee", "intern"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: "Please sign in again" });
    const { data: me } = await db.from("profiles").select("role,active").eq("id", user.id).single();
    if (!me || me.role !== "admin" || !me.active) return json({ error: "Admin only" });

    const b = await req.json();
    const role = b.role;
    if (role && !ROLES.includes(role)) return json({ error: "Invalid role" });

    if (b.action === "create") {
      const un = String(b.username || "").trim().toLowerCase();
      if (!b.name || !un || String(b.password || "").length < 8)
        return json({ error: "Name, username and a password of 8+ characters are required" });
      if (!/^[a-z0-9._@+-]+$/.test(un))
        return json({ error: "Username may use letters, numbers and . _ - only" });
      const email = un.includes("@") ? un : `${un}@dailyhaulage.local`;
      const { data, error } = await db.auth.admin.createUser({
        email, password: String(b.password), email_confirm: true, user_metadata: { name: b.name },
      });
      if (error) return json({ error: error.message });
      await db.from("profiles").update({
        name: b.name, role: role || "intern", phone: b.phone || "", target: parseInt(b.target) || 15,
      }).eq("id", data.user.id);
      return json({ ok: true });
    }

    if (b.action === "update") {
      if (b.id === user.id && (b.active === false || (role && role !== "admin")))
        return json({ error: "You cannot disable or demote yourself" });
      const p: Record<string, unknown> = {};
      for (const k of ["name", "phone"]) if (b[k] !== undefined) p[k] = b[k];
      if (role) p.role = role;
      if (b.target !== undefined) p.target = parseInt(b.target) || 15;
      if (b.active !== undefined) p.active = !!b.active;
      const a: Record<string, unknown> = {};
      if (b.password) {
        if (String(b.password).length < 8) return json({ error: "Password must be 8+ characters" });
        a.password = String(b.password);
      }
      if (b.active !== undefined) a.ban_duration = b.active ? "none" : "876000h";
      if (Object.keys(a).length) {
        const { error } = await db.auth.admin.updateUserById(b.id, a);
        if (error) return json({ error: error.message });
      }
      const { error } = await db.from("profiles").update(p).eq("id", b.id);
      if (error) return json({ error: error.message });
      return json({ ok: true });
    }
    return json({ error: "Unknown action" });
  } catch (e) {
    return json({ error: String((e as Error).message || e) });
  }
});
