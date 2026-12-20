// Configuración pública del cliente.
// Aquí SOLO van claves públicas: la clave "publishable" de Supabase y la clave PÚBLICA VAPID.
// Nunca pongas aquí la service_role / secret key de Supabase ni la clave privada VAPID.
window.NEVERA_CONFIG = {
  SUPABASE_URL: 'https://ecagppjryzrzozjlamwe.supabase.co',
  SUPABASE_KEY: 'sb_publishable_g2A9KqUnIqXC4QmSPokLiA_wlvX0D4u',
  VAPID_PUBLIC: 'BDT4ZKLIunbPjYRdYI5nqLULEHFckDRjB655LbvEgpcmfwqkA9W7xiq5NnU-Zda48idGZTWag0i-L77_-coCDpE',
  // Días de antelación con los que un producto se marca como "caduca pronto".
  AVISO_DIAS: 2
};
