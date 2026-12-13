-- /api/rsvp counts recent parties per connection (keyed hash of the IP).
alter table public.guests add column if not exists submitted_from text;
create index if not exists guests_submitted_from_created_at_idx on public.guests (submitted_from, created_at);
-- The Resend webhook matches events on this.
create index if not exists guests_confirmation_email_id_idx on public.guests (confirmation_email_id);
-- Rate limit by address.
create index if not exists guests_email_idx on public.guests (email);
