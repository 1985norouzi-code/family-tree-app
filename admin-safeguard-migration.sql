-- Live safeguard migration for the family-tree app.
-- Run once in Supabase SQL Editor. Idempotent: safe to run again.
-- It does not create users and does not change family data.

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

drop trigger if exists profiles_protect on public.profiles;
create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_fields();

drop trigger if exists profiles_protect_delete on public.profiles;
create trigger profiles_protect_delete before delete on public.profiles
  for each row execute function public.protect_profile_delete();

-- Restore the reserved main admin after the incident. Run only after checking
-- that username='admin' is Norouz's account. The trigger permits this restore
-- because the new values are role='admin' and is_active=true.
-- update public.profiles
-- set display_name = 'نوروز نوروزی', role = 'admin', is_active = true
-- where lower(username) = 'admin';
