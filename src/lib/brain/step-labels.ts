/** A short, human line for what Martha is doing while a tool runs, shown in chat as she works. */
const LABELS: [RegExp, string][] = [
  [/^(search_inbox|read_thread)$/, "Checking your email"],
  [/^(calendar|calendar_change)$/, "Checking your calendar"],
  [/^schedule_tasks$/, "Finding free time on your calendar"],
  [/^(search_notion|read_notion_page)$/, "Looking in Notion"],
  [/^search_memory$/, "Searching what I know"],
  [/^meeting_notes$/, "Reading meeting notes"],
  [/^(list_tasks|whats_waiting|partner_requests)$/, "Looking at your tasks"],
  [/^(create_task|complete_task|reopen_task|not_a_task|set_task_horizon|quick_note)$/, "Updating your tasks"],
  [/^(delegate_task|suggest_delegations|find_person)$/, "Sorting out who should take it"],
  [/^(draft_message|send_draft|answer_partner)$/, "Writing the message"],
  [/^(health_today|health_week|review_health_week|fitness_profile)$/, "Checking your health data"],
  [/^(log_meal|log_workout|log_water|log_body_metric|save_fitness_profile|save_health_plan|gym_log)$/, "Updating your health log"],
  [/^training_progress$/, "Checking your training"],
  [/^(money_summary)$/, "Checking your money"],
  [/^(log_expense|log_income|add_recurring|mark_fixed_paid|add_investment)$/, "Updating your money"],
  [/^(draft_week_plan|get_week_plan|set_ideal_week)$/, "Working on your week"],
  [/^(remember|forget|save_compass|save_quest|set_area_status|set_business_priority|log_journal)$/, "Noting that down"],
  [/^(vault_find|vault_save)$/, "Looking in your documents"],
];

export function stepLabel(names: string[]): string {
  const seen: string[] = [];
  for (const n of names) {
    const label = LABELS.find(([re]) => re.test(n))?.[1] ?? "Looking that up";
    if (!seen.includes(label)) seen.push(label);
  }
  return seen.slice(0, 2).join(" · ");
}
