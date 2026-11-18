// Reader's words for the Question model: is a final question waiting, and is each tab showing that same question?
export const title = "A final question, with two tabs open";
const tab = (v: any, t: string) => (v.shown[t] === "none" ? "shows nothing" : v.shown[t] === v.q ? "shows the question" : "shows an old question");
export const state = (v: any) => `${v.q === "none" ? "No question waits" : "A question waits"}; A ${tab(v, "A")}; B ${tab(v, "B")}`;
export const step = (a: string, from: any, to: any) => {
  if (a === "YouAsk") return "you press Not true in a tab";
  if (a === "YouSayYes") return to.rejected.length > from.rejected.length ? "you say yes and a fact is rejected" : "you say yes, the question had changed, it is shown again";
  if (a === "YouSayNo") return "you say no";
  if (a === "TabRefreshes") return null;
  return a;
};
