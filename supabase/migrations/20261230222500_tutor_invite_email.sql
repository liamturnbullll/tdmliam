-- An invite can be tied to one address, so a forwarded link is no use to anyone else.
alter table public.tutor_invites add column email text check (email = lower(email));
