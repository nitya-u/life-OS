-- Each teammate's own ClickUp list ("Sahil's Tasks"): tasks Nitya hands off move there,
-- because teammates can't open "Nitya's Tasks" in his personal space.
alter table public.people add column if not exists clickup_list_id text;
