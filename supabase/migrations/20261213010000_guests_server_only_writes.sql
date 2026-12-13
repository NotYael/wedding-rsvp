-- RSVPs are saved only through /api/rsvp, which validates and rate-limits them
-- and writes with the server key. The browser can no longer write guest rows.
drop policy if exists guests_insert_public on public.guests;
revoke insert, update, delete, truncate, references, trigger on public.guests from anon, authenticated;
-- No anon SELECT policy exists; the admin reads as `authenticated` under guests_select_by_admin_role.
revoke select on public.guests from anon;
