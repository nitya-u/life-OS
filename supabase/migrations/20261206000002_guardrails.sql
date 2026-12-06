-- Life OS: security guardrails
--
-- Rule: no government ID numbers, insurance policy numbers, bank/card account
-- numbers, passwords or one-time codes are stored. The app redacts text before
-- it writes (src/lib/redact.ts); these triggers are the second line of defence
-- so nothing slips in through a manual insert or a future code path.
--
-- Keep the patterns in sync with src/lib/redact.ts.

create or replace function public.redact_sensitive(input text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  out text := input;
begin
  if out is null then
    return null;
  end if;

  -- Unlabelled ID shapes first (longest first), then labelled secrets.
  -- Payment card numbers (15-19 digits, optional spaces/dashes)
  out := regexp_replace(out, '\y[0-9](?:[ -]?[0-9]){14,18}\y', '[REDACTED-CARD]', 'g');

  -- PAN (India): ABCDE1234F
  out := regexp_replace(out, '\y[A-Z]{5}[0-9]{4}[A-Z]\y', '[REDACTED-ID]', 'g');
  -- Aadhaar: 12 digits, first 2-9, optionally grouped 4-4-4
  out := regexp_replace(out, '(?<!\+)\y[2-9][0-9]{3}[ -]?[0-9]{4}[ -]?[0-9]{4}\y', '[REDACTED-ID]', 'g');
  -- US SSN
  out := regexp_replace(out, '\y[0-9]{3}-[0-9]{2}-[0-9]{4}\y', '[REDACTED-ID]', 'g');
  -- Passwords: anything after "password:" goes, digits or not.
  out := regexp_replace(out, '((password|passcode|pwd)\s*(is|:|=)\s*)\S{4,}', '\1[REDACTED]', 'gi');
  -- Labelled secrets: keep the label, drop the value. The value must contain a digit
  -- ("pin this doc" is left alone; "PIN: 4821" is not).
  out := regexp_replace(out,
    '((password|passcode|pwd|pin|otp|one[- ]time (pass(word|code)|code)|verification code|security code|cvv|'
    || 'policy\s*(no\.?|number|#)|account\s*(no\.?|number|#)|a/c\s*(no\.?)?|'
    || 'passport\s*(no\.?|number|#)?|aadhaa?r\s*(no\.?|number|#)?|pan\s*(no\.?|number|#)?|'
    || 'ssn|social security( number)?|licen[cs]e\s*(no\.?|number|#))'
    || '\s*(is|:|#|-|=)?\s*)(?=[A-Za-z/-]*[0-9])[A-Za-z0-9/-]{4,}',
    '\1[REDACTED]', 'gi');

  return out;
end $$;

-- Generic trigger: redacts the columns named in TG_ARGV.
create or replace function public.redact_columns()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  col text;
  rec jsonb := to_jsonb(new);
begin
  foreach col in array tg_argv loop
    if rec ? col and jsonb_typeof(rec -> col) = 'string' then
      rec := jsonb_set(rec, array[col], to_jsonb(public.redact_sensitive(rec ->> col)));
    end if;
  end loop;
  new := jsonb_populate_record(new, rec);
  return new;
end $$;

create trigger messages_redact before insert or update on public.messages
  for each row execute function public.redact_columns('body_text', 'snippet');
create trigger threads_redact before insert or update on public.threads
  for each row execute function public.redact_columns('subject', 'summary');
create trigger tasks_redact before insert or update on public.tasks
  for each row execute function public.redact_columns('title', 'details', 'source_quote');
create trigger reply_drafts_redact before insert or update on public.reply_drafts
  for each row execute function public.redact_columns('body');
create trigger journal_redact before insert or update on public.journal_entries
  for each row execute function public.redact_columns('body');
create trigger people_redact before insert or update on public.people
  for each row execute function public.redact_columns('notes');
create trigger expenses_redact before insert or update on public.expenses
  for each row execute function public.redact_columns('notes', 'merchant');
create trigger meals_redact before insert or update on public.meals
  for each row execute function public.redact_columns('notes', 'description');
create trigger life_admin_redact before insert or update on public.life_admin
  for each row execute function public.redact_columns('title', 'provider', 'kept_in', 'notes');
