-- =====================================================================
--  GAMME MARKET · Boîte à idées (suggestions de produits) + n° de réservation
--  À coller dans Supabase : SQL Editor > New query > Run.
--  Le script peut être relancé sans risque (il ne supprime aucune donnée).
-- =====================================================================

-- 1) Tables -----------------------------------------------------------
create table if not exists public.suggestions (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  last_request_at timestamptz not null default now(),
  name            text not null check (char_length(name) between 2 and 80),
  name_key        text not null,
  aliases         text[] not null default '{}',
  brand           text check (char_length(brand) <= 80),
  category        text check (char_length(category) <= 40),
  country         text check (char_length(country) <= 40),
  photo_path      text check (char_length(photo_path) <= 60),
  votes           integer not null default 1 check (votes >= 0),
  status          text not null default 'nouvelle'
                  check (status in ('nouvelle','etude','commandee','arrivee','refusee')),
  product_id      bigint references public.products(id) on delete set null,
  note            text check (char_length(note) <= 1000),
  updated_at      timestamptz not null default now()
);
create unique index if not exists suggestions_name_key_idx on public.suggestions (name_key);
create index if not exists suggestions_status_idx on public.suggestions (status);

-- Coordonnées des clients à prévenir (jamais lisibles par le public)
create table if not exists public.suggestion_contacts (
  id             bigint generated always as identity primary key,
  suggestion_id  bigint not null references public.suggestions(id) on delete cascade,
  created_at     timestamptz not null default now(),
  first_name     text check (char_length(first_name) <= 40),
  contact        text check (char_length(contact) <= 120),
  notified_at    timestamptz
);
create index if not exists suggestion_contacts_sid_idx on public.suggestion_contacts (suggestion_id);

-- Historique des demandes (statistiques + limite anti-spam)
create table if not exists public.suggestion_events (
  id             bigint generated always as identity primary key,
  created_at     timestamptz not null default now(),
  suggestion_id  bigint references public.suggestions(id) on delete cascade,
  kind           text not null check (kind in ('new','vote','follow')),
  ip_hash        text
);
create index if not exists suggestion_events_ip_idx on public.suggestion_events (ip_hash, created_at);
create index if not exists suggestion_events_date_idx on public.suggestion_events (created_at);

-- 2) Sécurité : aucun accès direct pour le public, tout pour le gérant connecté
alter table public.suggestions         enable row level security;
alter table public.suggestion_contacts enable row level security;
alter table public.suggestion_events   enable row level security;

drop policy if exists "Gerant suggestions" on public.suggestions;
create policy "Gerant suggestions" on public.suggestions for all to authenticated using (true) with check (true);
drop policy if exists "Gerant contacts" on public.suggestion_contacts;
create policy "Gerant contacts" on public.suggestion_contacts for all to authenticated using (true) with check (true);
drop policy if exists "Gerant evenements" on public.suggestion_events;
create policy "Gerant evenements" on public.suggestion_events for all to authenticated using (true) with check (true);

revoke all on public.suggestions, public.suggestion_contacts, public.suggestion_events from anon;

-- 3) Outils internes ----------------------------------------------------
-- Clé de comparaison : minuscules, sans accents, sans ponctuation, sans « s » final
-- (« Attiéké surgelés 1kg » et « attieke surgele 1 kg » donnent la même clé).
create or replace function public.gm_key(t text) returns text
language sql immutable set search_path = public as $$
  select trim(regexp_replace(
           regexp_replace(
             regexp_replace(
               regexp_replace(
                 translate(lower(coalesce(t,'')),
                   'àâäáãåçéèêëíìîïñóòôöõúùûüýÿ', 'aaaaaaceeeeiiiinooooouuuuyy'),
                 '[^a-z0-9]+', ' ', 'g'),
               '([0-9])([a-z])', '\1 \2', 'g'),
             '([a-z]{3,})s( |$)', '\1\2', 'g'),
           ' +', ' ', 'g'));
$$;

-- Empreinte de la connexion (l'adresse IP n'est jamais stockée en clair)
create or replace function public.gm_ip_hash() returns text
language plpgsql stable set search_path = public as $$
declare ip text;
begin
  begin
    ip := split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1);
  exception when others then ip := '';
  end;
  if coalesce(trim(ip),'') = '' then return null; end if;
  return md5('gamme-market:' || trim(ip));
end $$;

-- Limite anti-spam : 8 actions par heure et par connexion
create or replace function public.gm_check_rate(h text) returns void
language plpgsql set search_path = public as $$
begin
  if h is not null and (select count(*) from public.suggestion_events
                        where ip_hash = h and created_at > now() - interval '1 hour') >= 8 then
    raise exception 'Trop de demandes depuis cette connexion. Réessayez dans une heure.' using errcode = 'P0001';
  end if;
end $$;

-- Contrôle d'un contact (téléphone ou e-mail)
create or replace function public.gm_clean_contact(c text) returns text
language plpgsql immutable set search_path = public as $$
declare v text := trim(coalesce(c,''));
begin
  if v = '' then return null; end if;
  if char_length(v) > 120 then raise exception 'Contact trop long.' using errcode = 'P0001'; end if;
  if v ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return lower(v); end if;
  if char_length(regexp_replace(v, '\D', '', 'g')) between 9 and 15 then return v; end if;
  raise exception 'Indiquez un numéro de téléphone ou un e-mail valide.' using errcode = 'P0001';
end $$;

-- 4) Fonctions publiques (appelées par le site) ------------------------
-- Liste publique : noms, nombre de demandes, statut. Aucune coordonnée.
create or replace function public.suggestion_list()
returns table (id bigint, name text, aliases text[], votes integer, status text, country text, category text, product_id bigint, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.aliases, s.votes, s.status, s.country, s.category, s.product_id, s.updated_at
  from public.suggestions s
  where s.status <> 'refusee'
  order by s.votes desc, s.last_request_at desc
  limit 300;
$$;

-- Nouvelle suggestion (ou +1 si le même produit existe déjà)
create or replace function public.suggestion_submit(
  p_name text, p_brand text default null, p_category text default null, p_country text default null,
  p_photo_path text default null, p_first_name text default null, p_contact text default null,
  p_website text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name,'')), '\s+', ' ', 'g');
  v_key text; v_id bigint; v_votes integer; v_contact text; v_photo text; h text := public.gm_ip_hash();
begin
  -- Champ piège rempli = robot : on fait semblant d'accepter
  if coalesce(p_website,'') <> '' then return json_build_object('ok', true, 'votes', 1); end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'Indiquez le nom du produit (2 à 80 caractères).' using errcode = 'P0001';
  end if;
  v_key := public.gm_key(v_name);
  if v_key = '' then raise exception 'Nom de produit invalide.' using errcode = 'P0001'; end if;
  perform public.gm_check_rate(h);
  v_contact := public.gm_clean_contact(p_contact);
  v_photo := case when p_photo_path ~ '^[0-9a-f-]{36}\.(webp|jpg)$' then p_photo_path end;

  insert into public.suggestions as s (name, name_key, brand, category, country, photo_path)
  values (v_name, v_key,
          nullif(left(trim(coalesce(p_brand,'')), 80), ''),
          nullif(left(trim(coalesce(p_category,'')), 40), ''),
          nullif(left(trim(coalesce(p_country,'')), 40), ''),
          v_photo)
  on conflict (name_key) do update
    set votes = s.votes + 1,
        last_request_at = now(),
        updated_at = now(),
        brand = coalesce(s.brand, excluded.brand),
        category = coalesce(s.category, excluded.category),
        country = coalesce(s.country, excluded.country),
        photo_path = coalesce(s.photo_path, excluded.photo_path),
        aliases = case when s.name = excluded.name or excluded.name = any(s.aliases) or cardinality(s.aliases) >= 20
                       then s.aliases else s.aliases || excluded.name end
  returning id, votes into v_id, v_votes;

  insert into public.suggestion_events (suggestion_id, kind, ip_hash) values (v_id, 'new', h);
  -- Ménage RGPD : contacts jamais utilisés effacés après 12 mois, empreintes de connexion après 30 jours
  update public.suggestion_contacts set contact = null where contact is not null and created_at < now() - interval '12 months';
  update public.suggestion_events set ip_hash = null where ip_hash is not null and created_at < now() - interval '30 days';
  if v_contact is not null then
    insert into public.suggestion_contacts (suggestion_id, first_name, contact)
    values (v_id, nullif(left(trim(coalesce(p_first_name,'')), 40), ''), v_contact);
  end if;
  return json_build_object('ok', true, 'id', v_id, 'votes', v_votes);
end $$;

-- « Moi aussi » sur une suggestion existante
create or replace function public.suggestion_vote(p_id bigint)
returns json language plpgsql security definer set search_path = public as $$
declare v_votes integer; h text := public.gm_ip_hash();
begin
  perform public.gm_check_rate(h);
  update public.suggestions set votes = votes + 1, last_request_at = now(), updated_at = now()
   where id = p_id and status <> 'refusee'
  returning votes into v_votes;
  if v_votes is null then raise exception 'Suggestion introuvable.' using errcode = 'P0001'; end if;
  insert into public.suggestion_events (suggestion_id, kind, ip_hash) values (p_id, 'vote', h);
  return json_build_object('ok', true, 'id', p_id, 'votes', v_votes);
end $$;

-- « Me prévenir » après un « Moi aussi »
create or replace function public.suggestion_follow(p_id bigint, p_first_name text, p_contact text)
returns json language plpgsql security definer set search_path = public as $$
declare v_contact text; h text := public.gm_ip_hash();
begin
  perform public.gm_check_rate(h);
  v_contact := public.gm_clean_contact(p_contact);
  if v_contact is null then raise exception 'Indiquez un numéro de téléphone ou un e-mail.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.suggestions where id = p_id and status <> 'refusee') then
    raise exception 'Suggestion introuvable.' using errcode = 'P0001';
  end if;
  insert into public.suggestion_contacts (suggestion_id, first_name, contact)
  values (p_id, nullif(left(trim(coalesce(p_first_name,'')), 40), ''), v_contact);
  insert into public.suggestion_events (suggestion_id, kind, ip_hash) values (p_id, 'follow', h);
  return json_build_object('ok', true);
end $$;

-- Droits : le public n'appelle que les 4 fonctions du site
revoke execute on function public.gm_ip_hash(), public.gm_check_rate(text), public.gm_clean_contact(text) from public, anon;
grant execute on function public.suggestion_list() to anon, authenticated;
grant execute on function public.suggestion_submit(text,text,text,text,text,text,text,text) to anon, authenticated;
grant execute on function public.suggestion_vote(bigint) to anon, authenticated;
grant execute on function public.suggestion_follow(bigint,text,text) to anon, authenticated;

-- 5) Photos envoyées par les clients (espace privé, 5 Mo max) --------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('suggestions', 'suggestions', false, 5242880, array['image/webp','image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/webp','image/jpeg'];

drop policy if exists "Suggestions envoi photo" on storage.objects;
create policy "Suggestions envoi photo" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'suggestions' and name ~ '^[0-9a-f-]{36}\.(webp|jpg)$');
drop policy if exists "Suggestions lecture gerant" on storage.objects;
create policy "Suggestions lecture gerant" on storage.objects for select to authenticated
  using (bucket_id = 'suggestions');
drop policy if exists "Suggestions suppression gerant" on storage.objects;
create policy "Suggestions suppression gerant" on storage.objects for delete to authenticated
  using (bucket_id = 'suggestions');

-- 6) Numéro de réservation (regroupe les lignes d'une même commande) -------
alter table public.reservations add column if not exists ref text check (char_length(ref) <= 20);
create index if not exists reservations_ref_idx on public.reservations (ref);
