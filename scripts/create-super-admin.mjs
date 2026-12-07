// Cria o Super Admin (login por usuário, senha definida no 1º acesso).
// Uso: npm run admin:create -- lpsc "Lucas"   (lê .env.local)
import { createClient } from "@supabase/supabase-js";

const [username = "lpsc", fullName = "Super Admin"] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
const db = createClient(url, key, { auth: { persistSession: false } });

// E-mail interno (o Supabase Auth exige e-mail); o login na tela é só o usuário.
const email = `${username}@admin.taperpass.app`;

const { data: existing } = await db.from("profiles").select("id").eq("username", username).maybeSingle();
let id = existing?.id;
if (!id) {
  const { data, error } = await db.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { full_name: fullName, username },
  });
  if (error) { console.error(error.message); process.exit(1); }
  id = data.user.id;
}
const { error } = await db.from("profiles")
  .update({ username, is_platform_admin: true, must_set_password: true, full_name: fullName }).eq("id", id);
if (error) { console.error(error.message); process.exit(1); }

console.log(`Super Admin "${username}" pronto (id ${id}).`);
console.log(`1º acesso: /admin/primeiro-acesso com o usuário "${username}" e o código ADMIN_SETUP_TOKEN do .env.`);
