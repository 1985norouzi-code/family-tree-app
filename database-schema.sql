-- شجره‌ی خانواده — مهاجرت Supabase/PostgreSQL
-- Idempotent: اجرای دوباره‌ی این فایل روی همان پروژه امن است.
-- در Supabase Dashboard > SQL Editor اجرا شود. هیچ کلید محرمانه‌ای در این فایل نیست.
-- امنیت برنامه بر Row Level Security استوار است؛ کلید publishable/anon به‌تنهایی مجوز دور زدن RLS نمی‌دهد.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null,
  role text not null default 'viewer'
    check (role in ('admin','branch_editor','contributor','viewer')),
  person_id uuid,
  branch_root_person_id uuid,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.persons (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (length(trim(first_name)) > 0),
  last_name text,
  gender text not null default 'U' check (gender in ('M','F','U')),
  birth_date date,
  birth_date_persian text,
  birth_date_text text,
  death_date date,
  death_date_persian text,
  death_date_text text,
  birth_place text,
  death_place text,
  note text,
  is_living boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.families (
  id uuid primary key default gen_random_uuid(),
  partner1_id uuid references public.persons(id) on delete restrict,
  partner2_id uuid references public.persons(id) on delete restrict,
  marriage_date date,
  marriage_date_persian text,
  marriage_date_text text,
  marriage_place text,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (partner1_id is not null or partner2_id is not null),
  check (partner1_id is null or partner2_id is null or partner1_id <> partner2_id)
);

create table if not exists public.family_children (
  family_id uuid not null references public.families(id) on delete cascade,
  child_id uuid not null references public.persons(id) on delete cascade,
  relation_to_partner1 text not null default 'biological'
    check (relation_to_partner1 in ('biological','step','adoptive','foster')),
  relation_to_partner2 text not null default 'biological'
    check (relation_to_partner2 in ('biological','step','adoptive','foster')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (family_id, child_id)
);

create table if not exists public.change_requests (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.profiles(id) on delete cascade,
  change_type text not null check (change_type in (
    'create_person','update_person','delete_person',
    'create_family','update_family','delete_family',
    'link_child','unlink_child'
  )),
  entity_type text,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected')),
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.change_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

-- ستون‌های نسخه‌های قدیمی‌تر طرح، اگر جدول‌ها قبلاً ساخته شده باشند.
alter table public.profiles add column if not exists updated_at timestamptz not null default now();
alter table public.persons add column if not exists birth_date date;
alter table public.persons add column if not exists birth_date_persian text;
alter table public.persons add column if not exists death_date date;
alter table public.persons add column if not exists death_date_persian text;
alter table public.persons add column if not exists updated_by uuid references public.profiles(id) on delete set null;
alter table public.persons add column if not exists deleted_at timestamptz;
alter table public.families add column if not exists marriage_date date;
alter table public.families add column if not exists marriage_date_persian text;
alter table public.families add column if not exists updated_by uuid references public.profiles(id) on delete set null;
alter table public.families add column if not exists updated_at timestamptz not null default now();
alter table public.families add column if not exists deleted_at timestamptz;
alter table public.family_children add column if not exists created_by uuid references public.profiles(id) on delete set null;
alter table public.family_children add column if not exists created_at timestamptz not null default now();
alter table public.family_children add column if not exists updated_at timestamptz not null default now();
alter table public.change_requests add column if not exists entity_type text;
alter table public.change_requests add column if not exists entity_id uuid;
alter table public.change_requests add column if not exists review_note text;
alter table public.change_requests add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname='profiles_person_fk') then
    alter table public.profiles add constraint profiles_person_fk
      foreign key (person_id) references public.persons(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname='profiles_branch_root_fk') then
    alter table public.profiles add constraint profiles_branch_root_fk
      foreign key (branch_root_person_id) references public.persons(id) on delete set null;
  end if;
end $$;

create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username));
create index if not exists persons_name_idx on public.persons (lower(first_name), lower(coalesce(last_name,'')));
create index if not exists persons_deleted_idx on public.persons (deleted_at);
create index if not exists families_partner1_idx on public.families (partner1_id);
create index if not exists families_partner2_idx on public.families (partner2_id);
create index if not exists family_children_child_idx on public.family_children (child_id);
create index if not exists change_requests_status_idx on public.change_requests (status, created_at desc);
create index if not exists change_log_entity_idx on public.change_log (entity_type, entity_id, created_at desc);

-- یک زوج مشخص فقط یک رکورد خانواده‌ی فعال داشته باشد؛ ازدواج‌های جدا رکورد جدا دارند.
create unique index if not exists families_active_pair_uidx
  on public.families (
    least(coalesce(partner1_id,'00000000-0000-0000-0000-000000000000'::uuid),
          coalesce(partner2_id,'00000000-0000-0000-0000-000000000000'::uuid)),
    greatest(coalesce(partner1_id,'00000000-0000-0000-0000-000000000000'::uuid),
             coalesce(partner2_id,'00000000-0000-0000-0000-000000000000'::uuid))
  ) where deleted_at is null and partner1_id is not null and partner2_id is not null;

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER فقط برای خواندن پروفایل/شاخه و جلوگیری از recursion در RLS)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile()
returns public.profiles
language sql stable security definer set search_path = public
as $$ select p.* from public.profiles p where p.id = auth.uid() $$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and is_active) $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and is_active and role='admin') $$;

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public
as $$ select role from public.profiles where id=auth.uid() and is_active $$;

-- شاخه = شخص ریشه + همه‌ی فرزندان/نوه‌ها + همسران ریشه و فرزندان.
-- همسر داخل شاخه است تا ویرایشگر بتواند همسر و فرزندان شاخه را کامل کند،
-- اما والدین/خواهر و برادرهای بیرون شاخه قابل ویرایش نیستند.
create or replace function public.branch_person_ids(p_root uuid)
returns setof uuid
language sql stable security definer set search_path = public
as $$
  with recursive descendants(id, path) as (
    select p_root, array[p_root]
    where p_root is not null
    union all
    select fc.child_id, d.path || fc.child_id
    from descendants d
    join public.families f
      on f.deleted_at is null and (f.partner1_id=d.id or f.partner2_id=d.id)
    join public.family_children fc on fc.family_id=f.id
    join public.persons child on child.id=fc.child_id and child.deleted_at is null
    where not (fc.child_id = any(d.path))
  ), branch as (
    select id from descendants
    union
    select case when f.partner1_id=d.id then f.partner2_id else f.partner1_id end
    from descendants d
    join public.families f
      on f.deleted_at is null and (f.partner1_id=d.id or f.partner2_id=d.id)
    where coalesce(case when f.partner1_id=d.id then f.partner2_id else f.partner1_id end, d.id) <> d.id
  )
  select distinct id from branch where id is not null
$$;

create or replace function public.can_edit_person(p_person_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.profiles p
    where p.id=auth.uid() and p.is_active and p.role='branch_editor'
      and p_person_id in (select public.branch_person_ids(p.branch_root_person_id))
  )
$$;

create or replace function public.can_edit_family(p_family_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1
    from public.profiles p
    join public.families f on f.id=p_family_id and f.deleted_at is null
    where p.id=auth.uid() and p.is_active and p.role='branch_editor'
      and (
        f.partner1_id in (select public.branch_person_ids(p.branch_root_person_id))
        or f.partner2_id in (select public.branch_person_ids(p.branch_root_person_id))
      )
  )
$$;

-- ---------------------------------------------------------------------------
-- Triggers: updated_at, جلوگیری از ارتقای نقش توسط خود کاربر، audit log
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public
as $$ begin new.updated_at := now(); return new; end $$;

create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  -- The reserved main-admin account can be restored to admin/active by a
  -- privileged SQL operation, but can never be demoted, deactivated, or renamed.
  if lower(old.username) = 'admin' and (
       lower(new.username) <> 'admin'
       or new.role <> 'admin'
       or new.is_active is distinct from true
     ) then
    raise exception 'حساب مدیر اصلی admin را نمی‌توان از مدیریت خارج، غیرفعال یا تغییر نام کاربری داد';
  end if;

  -- An admin cannot demote or deactivate their own account, even if another
  -- admin exists. This prevents the sole-admin overwrite/lockout incident.
  if auth.uid() = old.id and old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or new.is_active is distinct from true) then
    raise exception 'مدیر نمی‌تواند نقش یا وضعیت فعال حساب خودش را تغییر دهد';
  end if;

  -- Never demote/deactivate the last active admin. Restoring an admin
  -- (new.role='admin' and new.is_active=true) is always allowed by this check.
  if old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or new.is_active is distinct from true)
     and not exists (
       select 1 from public.profiles p
       where p.id <> old.id and p.role = 'admin' and p.is_active
     ) then
    raise exception 'آخرین مدیر فعال را نمی‌توان از مدیریت خارج یا غیرفعال کرد';
  end if;

  if auth.uid() is not null and not public.is_admin() then
    if new.id <> old.id or new.username <> old.username or new.role <> old.role
       or new.person_id is distinct from old.person_id
       or new.branch_root_person_id is distinct from old.branch_root_person_id
       or new.is_active <> old.is_active then
      raise exception 'فقط مدیر می‌تواند نقش، شاخه یا وضعیت حساب را تغییر دهد';
    end if;
  end if;
  return new;
end $$;

create or replace function public.protect_profile_delete()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if lower(old.username) = 'admin' then
    raise exception 'حساب مدیر اصلی admin را نمی‌توان حذف کرد';
  end if;
  if old.role = 'admin' and old.is_active and not exists (
       select 1 from public.profiles p
       where p.id <> old.id and p.role = 'admin' and p.is_active
     ) then
    raise exception 'آخرین مدیر فعال را نمی‌توان حذف کرد';
  end if;
  return old;
end $$;

create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_entity_id uuid;
begin
  v_entity_id := case
    when tg_table_name='family_children' then coalesce((to_jsonb(new)->>'child_id')::uuid,(to_jsonb(old)->>'child_id')::uuid)
    else coalesce((to_jsonb(new)->>'id')::uuid,(to_jsonb(old)->>'id')::uuid)
  end;
  insert into public.change_log(actor_id, entity_type, entity_id, action, before_data, after_data)
  values (
    auth.uid(), tg_table_name, v_entity_id, lower(tg_op),
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create or replace function public.protect_soft_delete()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and new.deleted_at is distinct from old.deleted_at then
    raise exception 'حذف فقط با تأیید مدیر انجام می‌شود';
  end if;
  return new;
end $$;

-- ساخت پروفایل غیرفعال برای کاربری که مدیر در Supabase Auth ساخته است.
-- مدیر بعداً در اپ نقش/شاخه را تعیین و حساب را فعال می‌کند. ثبت‌نام عمومی باید در Dashboard خاموش باشد.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_username text := coalesce(nullif(new.raw_user_meta_data->>'username',''),
                              split_part(new.email,'@',1),
                              'user-' || left(new.id::text,8));
  v_display text := coalesce(nullif(new.raw_user_meta_data->>'display_name',''), v_username);
begin
  if exists (select 1 from public.profiles where lower(username)=lower(v_username)) then
    v_username := v_username || '-' || left(new.id::text, 6);
  end if;
  insert into public.profiles(id, username, display_name, role, is_active)
  values (new.id, v_username, v_display, 'viewer', false)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

do $$
declare t text;
begin
  foreach t in array array['profiles','persons','families','family_children','change_requests'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.touch_updated_at()', t, t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.audit_row_change()', t, t);
  end loop;
end $$;

drop trigger if exists persons_protect_delete on public.persons;
create trigger persons_protect_delete before update on public.persons
  for each row execute function public.protect_soft_delete();
drop trigger if exists families_protect_delete on public.families;
create trigger families_protect_delete before update on public.families
  for each row execute function public.protect_soft_delete();

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();
drop trigger if exists profiles_protect_delete on public.profiles;
create trigger profiles_protect_delete before delete on public.profiles
  for each row execute function public.protect_profile_delete();

-- ---------------------------------------------------------------------------
-- RPCهای ساخت اتمیک برای ویرایشگر شاخه و تأیید درخواست‌ها
-- ---------------------------------------------------------------------------
create or replace function public.create_person_in_family(
  p_person jsonb,
  p_family_id uuid,
  p_relation_to_partner1 text default 'biological',
  p_relation_to_partner2 text default 'biological'
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid;
begin
  if not public.can_edit_family(p_family_id) then
    raise exception 'اجازه‌ی افزودن به این شاخه را ندارید';
  end if;
  insert into public.persons(
    first_name,last_name,gender,birth_date,birth_date_persian,birth_date_text,
    death_date,death_date_persian,death_date_text,birth_place,death_place,note,is_living,created_by,updated_by)
  values (
    p_person->>'first_name', nullif(p_person->>'last_name',''),
    coalesce(nullif(p_person->>'gender',''),'U'),
    nullif(p_person->>'birth_date','')::date, nullif(p_person->>'birth_date_persian',''), nullif(p_person->>'birth_date_text',''),
    nullif(p_person->>'death_date','')::date, nullif(p_person->>'death_date_persian',''), nullif(p_person->>'death_date_text',''),
    nullif(p_person->>'birth_place',''), nullif(p_person->>'death_place',''), nullif(p_person->>'note',''),
    coalesce((p_person->>'is_living')::boolean,true), auth.uid(), auth.uid())
  returning id into v_id;

  insert into public.family_children(family_id,child_id,relation_to_partner1,relation_to_partner2,created_by)
  values (p_family_id,v_id,p_relation_to_partner1,p_relation_to_partner2,auth.uid());
  return v_id;
end $$;

create or replace function public.create_spouse_person(
  p_existing_person_id uuid,
  p_person jsonb,
  p_marriage_date date default null,
  p_marriage_date_persian text default null,
  p_marriage_place text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_person_id uuid; v_family_id uuid;
begin
  if not public.can_edit_person(p_existing_person_id) then
    raise exception 'اجازه‌ی افزودن همسر به این شاخه را ندارید';
  end if;
  insert into public.persons(
    first_name,last_name,gender,birth_date,birth_date_persian,birth_date_text,
    death_date,death_date_persian,death_date_text,birth_place,death_place,note,is_living,created_by,updated_by)
  values (
    p_person->>'first_name', nullif(p_person->>'last_name',''),
    coalesce(nullif(p_person->>'gender',''),'U'),
    nullif(p_person->>'birth_date','')::date, nullif(p_person->>'birth_date_persian',''), nullif(p_person->>'birth_date_text',''),
    nullif(p_person->>'death_date','')::date, nullif(p_person->>'death_date_persian',''), nullif(p_person->>'death_date_text',''),
    nullif(p_person->>'birth_place',''), nullif(p_person->>'death_place',''), nullif(p_person->>'note',''),
    coalesce((p_person->>'is_living')::boolean,true), auth.uid(), auth.uid())
  returning id into v_person_id;

  insert into public.families(partner1_id,partner2_id,marriage_date,marriage_date_persian,marriage_place,created_by,updated_by)
  values (p_existing_person_id,v_person_id,p_marriage_date,p_marriage_date_persian,p_marriage_place,auth.uid(),auth.uid())
  returning id into v_family_id;
  return v_person_id;
end $$;

create or replace function public.review_change_request(
  p_request_id uuid,
  p_approve boolean,
  p_review_note text default null
) returns void
language plpgsql security definer set search_path = public
as $$
declare r public.change_requests%rowtype; v_id uuid; v_family_id uuid;
begin
  if not public.is_admin() then raise exception 'فقط مدیر می‌تواند درخواست را بررسی کند'; end if;
  select * into r from public.change_requests where id=p_request_id and status='pending' for update;
  if not found then raise exception 'درخواست در انتظار پیدا نشد'; end if;

  if p_approve then
    if r.change_type='create_person' then
      insert into public.persons(
        first_name,last_name,gender,birth_date,birth_date_persian,birth_date_text,
        death_date,death_date_persian,death_date_text,birth_place,death_place,note,is_living,created_by,updated_by)
      values (
        r.payload->>'first_name',nullif(r.payload->>'last_name',''),coalesce(nullif(r.payload->>'gender',''),'U'),
        nullif(r.payload->>'birth_date','')::date,nullif(r.payload->>'birth_date_persian',''),nullif(r.payload->>'birth_date_text',''),
        nullif(r.payload->>'death_date','')::date,nullif(r.payload->>'death_date_persian',''),nullif(r.payload->>'death_date_text',''),
        nullif(r.payload->>'birth_place',''),nullif(r.payload->>'death_place',''),nullif(r.payload->>'note',''),
        coalesce((r.payload->>'is_living')::boolean,true),r.requested_by,auth.uid())
      returning id into v_id;
      if nullif(r.payload->>'family_id','') is null
         and (nullif(r.payload->>'father_id','') is not null or nullif(r.payload->>'mother_id','') is not null) then
        select id into v_family_id from public.families
        where deleted_at is null
          and ((partner1_id=(r.payload->>'father_id')::uuid and partner2_id is not distinct from (r.payload->>'mother_id')::uuid)
            or (partner1_id=(r.payload->>'mother_id')::uuid and partner2_id is not distinct from (r.payload->>'father_id')::uuid))
        limit 1;
        if v_family_id is null then
          insert into public.families(partner1_id,partner2_id,created_by,updated_by)
          values ((r.payload->>'father_id')::uuid,(r.payload->>'mother_id')::uuid,r.requested_by,auth.uid())
          returning id into v_family_id;
        end if;
        r.payload := jsonb_set(r.payload,'{family_id}',to_jsonb(v_family_id::text));
      end if;
      if nullif(r.payload->>'family_id','') is not null then
        insert into public.family_children(family_id,child_id,relation_to_partner1,relation_to_partner2,created_by)
        values ((r.payload->>'family_id')::uuid,v_id,
          coalesce(nullif(r.payload->>'relation_to_partner1',''),'biological'),
          coalesce(nullif(r.payload->>'relation_to_partner2',''),'biological'),r.requested_by);
      elsif nullif(r.payload->>'spouse_id','') is not null then
        insert into public.families(partner1_id,partner2_id,created_by,updated_by)
        values ((r.payload->>'spouse_id')::uuid,v_id,r.requested_by,auth.uid());
      end if;
    elsif r.change_type='update_person' then
      update public.persons set
        first_name=coalesce(nullif(r.payload->>'first_name',''),first_name),
        last_name=nullif(r.payload->>'last_name',''),
        gender=coalesce(nullif(r.payload->>'gender',''),gender),
        birth_date=nullif(r.payload->>'birth_date','')::date,
        birth_date_persian=nullif(r.payload->>'birth_date_persian',''),
        death_date=nullif(r.payload->>'death_date','')::date,
        death_date_persian=nullif(r.payload->>'death_date_persian',''),
        birth_place=nullif(r.payload->>'birth_place',''),
        death_place=nullif(r.payload->>'death_place',''),
        note=nullif(r.payload->>'note',''),
        is_living=coalesce((r.payload->>'is_living')::boolean,is_living),
        updated_by=auth.uid()
      where id=r.entity_id;
    elsif r.change_type='delete_person' then
      update public.persons set deleted_at=now(), updated_by=auth.uid() where id=r.entity_id;
    elsif r.change_type='link_child' then
      insert into public.family_children(family_id,child_id,relation_to_partner1,relation_to_partner2,created_by)
      values ((r.payload->>'family_id')::uuid,(r.payload->>'child_id')::uuid,
        coalesce(nullif(r.payload->>'relation_to_partner1',''),'biological'),
        coalesce(nullif(r.payload->>'relation_to_partner2',''),'biological'),r.requested_by)
      on conflict (family_id,child_id) do update set
        relation_to_partner1=excluded.relation_to_partner1,
        relation_to_partner2=excluded.relation_to_partner2;
    elsif r.change_type='unlink_child' then
      delete from public.family_children
      where family_id=(r.payload->>'family_id')::uuid and child_id=(r.payload->>'child_id')::uuid;
    else
      raise exception 'این نوع درخواست هنوز برای تأیید خودکار پشتیبانی نمی‌شود: %', r.change_type;
    end if;
  end if;

  update public.change_requests
  set status=case when p_approve then 'approved' else 'rejected' end,
      review_note=p_review_note, reviewed_by=auth.uid(), reviewed_at=now()
  where id=p_request_id;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.persons enable row level security;
alter table public.families enable row level security;
alter table public.family_children enable row level security;
alter table public.change_requests enable row level security;
alter table public.change_log enable row level security;

-- پاک‌کردن سیاست‌های همین مهاجرت برای اجرای دوباره
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname='public'
      and tablename in ('profiles','persons','families','family_children','change_requests','change_log')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

create policy profiles_select_self_or_admin on public.profiles
  for select to authenticated using (id=auth.uid() or public.is_admin());
create policy profiles_insert_admin on public.profiles
  for insert to authenticated with check (public.is_admin());
create policy profiles_update_self_or_admin on public.profiles
  for update to authenticated
  using (id=auth.uid() or public.is_admin())
  with check (id=auth.uid() or public.is_admin());
create policy profiles_delete_admin on public.profiles
  for delete to authenticated using (public.is_admin());

create policy persons_select_active on public.persons
  for select to authenticated
  using (public.is_admin() or (public.is_active_user() and deleted_at is null));
create policy persons_insert_admin on public.persons
  for insert to authenticated with check (public.is_admin());
create policy persons_update_branch on public.persons
  for update to authenticated
  using (public.can_edit_person(id))
  with check (public.can_edit_person(id));
create policy persons_delete_admin on public.persons
  for delete to authenticated using (public.is_admin());

create policy families_select_active on public.families
  for select to authenticated
  using (public.is_admin() or (public.is_active_user() and deleted_at is null));
create policy families_insert_branch on public.families
  for insert to authenticated
  with check (
    public.is_admin()
    or (public.current_role()='branch_editor' and (
      public.can_edit_person(partner1_id) or public.can_edit_person(partner2_id)))
  );
create policy families_update_branch on public.families
  for update to authenticated
  using (public.can_edit_family(id))
  with check (public.can_edit_family(id));
create policy families_delete_admin on public.families
  for delete to authenticated using (public.is_admin());

create policy family_children_select_active on public.family_children
  for select to authenticated using (public.is_active_user());
create policy family_children_insert_branch on public.family_children
  for insert to authenticated
  with check (public.is_admin() or (public.can_edit_family(family_id) and public.can_edit_person(child_id)));
create policy family_children_update_branch on public.family_children
  for update to authenticated
  using (public.is_admin() or (public.can_edit_family(family_id) and public.can_edit_person(child_id)))
  with check (public.is_admin() or (public.can_edit_family(family_id) and public.can_edit_person(child_id)));
create policy family_children_delete_branch on public.family_children
  for delete to authenticated
  using (public.is_admin() or (public.can_edit_family(family_id) and public.can_edit_person(child_id)));

create policy change_requests_select_own_or_admin on public.change_requests
  for select to authenticated using (requested_by=auth.uid() or public.is_admin());
create policy change_requests_insert_contributor on public.change_requests
  for insert to authenticated
  with check (
    requested_by=auth.uid()
    and public.current_role() in ('contributor','branch_editor')
    and status='pending'
  );
create policy change_requests_update_admin on public.change_requests
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy change_requests_delete_own_pending_or_admin on public.change_requests
  for delete to authenticated
  using (public.is_admin() or (requested_by=auth.uid() and status='pending'));

create policy change_log_select_admin on public.change_log
  for select to authenticated using (public.is_admin());
-- برای change_log سیاست insert/update/delete وجود ندارد؛ فقط trigger امنیتی می‌نویسد.

revoke all on public.profiles, public.persons, public.families,
  public.family_children, public.change_requests, public.change_log from anon;
grant select, insert, update, delete on public.profiles, public.persons, public.families,
  public.family_children, public.change_requests to authenticated;
grant select on public.change_log to authenticated;
grant execute on function public.current_profile(), public.is_active_user(), public.is_admin(),
  public.current_role(), public.branch_person_ids(uuid), public.can_edit_person(uuid),
  public.can_edit_family(uuid), public.create_person_in_family(jsonb,uuid,text,text),
  public.create_spouse_person(uuid,jsonb,date,text,text),
  public.review_change_request(uuid,boolean,text) to authenticated;

commit;

-- ---------------------------------------------------------------------------
-- راه‌اندازی اولین مدیر (فقط یک بار، بعد از ساخت کاربر نوروز در Authentication > Users)
-- 1) در Dashboard ثبت‌نام عمومی را خاموش کنید و کاربر مدیر را با ایمیل/رمز موقت بسازید.
-- 2) ایمیل زیر را با ایمیل واقعی مدیر جایگزین و فقط همین بلوک را اجرا کنید.
-- 3) این دستور فقط وقتی مدیر فعالی وجود ندارد پروفایل را مدیر می‌کند.
-- ---------------------------------------------------------------------------
-- insert into public.profiles(id, username, display_name, role, is_active)
-- select id, 'norouz', 'نوروز نوروزی', 'admin', true
-- from auth.users where lower(email)=lower('REPLACE_WITH_ADMIN_EMAIL')
--   and not exists (select 1 from public.profiles where role='admin' and is_active)
-- on conflict (id) do update
--   set username=excluded.username, display_name=excluded.display_name,
--       role='admin', is_active=true
--   where not exists (
--     select 1 from public.profiles p
--     where p.role='admin' and p.is_active and p.id <> excluded.id
--   );
