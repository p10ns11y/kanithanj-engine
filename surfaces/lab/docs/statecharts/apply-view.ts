// Reader's words for the Apply model: what the page shows, and what the record holds.
export const title = "One job's application: the page and the record";
const page = { open: "Open the job page", submit: "Did you press Submit?", sent: "Sent" } as Record<string, string>;
const record = { none: "Nothing recorded", started: "Started", opened: "Opened", sent: "Sent" } as Record<string, string>;
export const state = (v: any) => ({ Page: page[v.screen], Record: record[v.rec] });
export const step = (a: string, from: any, to: any) => ({
  YouOpen: "you open the job page",
  YouSaySent: from.rec === "opened" ? "you say you sent it" : "you say you sent it [the core refuses]",
  YouOpenAgain: "you open it again after sending",
  YouReload: "you reload the page",
  NextDay: "a new day starts",
  FreshStore: "the app starts on a fresh data store",
} as Record<string, string | null>)[a] ?? a;
