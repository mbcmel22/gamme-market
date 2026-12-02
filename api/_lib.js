// Outils partagés des fonctions serveur (fiche produit, plan du site).
// Les clés sont publiques (clé « publishable ») : la base reste protégée par ses règles RLS.
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://tmtykunuhflrygbiwzka.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_Y-S6kayOP_rjm4EkxuwnuA_NmEl0wtN';
const SITE = 'https://www.gammemarket-cholet.fr';

async function rest(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY, Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  return r.json();
}
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const slugify = s => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'produit';
const productPath = p => `/p/${slugify(p.name)}-${p.id}`;
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const eur = n => Number(n).toFixed(2).replace('.', ',') + ' €';
const isBeauty = c => { const n = norm(c); return n.includes('cosmetique') || n.includes('beaute') || n.includes('hygiene'); };

module.exports = { rest, slugify, productPath, esc, eur, isBeauty, SITE };
