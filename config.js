/* Conexión pública a Supabase (proyecto fuera-de-serie-tienda; RR Clothes usa sus tablas rr_*).
   Esta llave "anon" es pública por diseño: la seguridad la dan las reglas RLS.
   NUNCA pongas aquí la service_role key. */
window.RR_CONFIG = {
  supabaseUrl: 'https://imrtjpbchckjrtoonbtd.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImltcnRqcGJjaGNranJ0b29uYnRkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAxMjY4OTAsImV4cCI6MjEwNTcwMjg5MH0.HRSBaiWZZd0Z1vy1eldv6Lxg2QtUssUuy8bhIPwVJwE',
};
