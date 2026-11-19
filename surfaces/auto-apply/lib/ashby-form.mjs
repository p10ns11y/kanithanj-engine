// Ashby posting form definition. The public posting query is a read: it does not submit.
// Field type, required, and options come from that definition. The DOM is only a fallback.
import { norm } from "./map.mjs";

const QUERY = [
  "query ApiJobPosting($organizationHostedJobsPageName: String!, $jobPostingId: String!) {",
  "jobPosting(organizationHostedJobsPageName: $organizationHostedJobsPageName, jobPostingId: $jobPostingId) {",
  "applicationForm { sections { fieldEntries { ... on FormFieldEntry { isRequired field } } } } } }",
].join(" ");

const KIND = {
  String: "text",
  Email: "email",
  Phone: "tel",
  Number: "text",
  LongText: "textarea",
  File: "file",
  Date: "text",
  Location: "text",
  Score: "text",
  SocialLink: "url",
  RichText: "textarea",
  ValueSelect: "select",
  MultiValueSelect: "multi",
  // Yes/No buttons. Not a consent checkbox.
  Boolean: "select",
};

function oneField(entry) {
  const field = entry.field || entry;
  const label = String(field.title || field.humanReadablePath || "").replace(/\*/g, "").replace(/\s+/g, " ").trim();
  if (!label) return null;
  const type = field.type || "String";
  const kind = KIND[type] || "unknown";
  const options = (field.selectableValues || []).map((v) => String(v.label || v.value || "").trim()).filter(Boolean);
  const out = { label, required: entry.isRequired === true, kind };
  if (kind === "select" || kind === "multi") out.options = options.length ? options : type === "Boolean" ? ["Yes", "No"] : [];
  return out;
}

function entriesOf(def) {
  if (!def || typeof def !== "object") return [];
  const form = def.applicationForm || def.applicationFormDefinition || def;
  if (Array.isArray(form.fields)) return form.fields;
  const sections = form.sections || [];
  const out = [];
  for (const section of sections) {
    const rows = section.fieldEntries || section.fields || [];
    out.push(...rows);
  }
  return out;
}

/** Fields from a posting form definition. ValueSelect is a select, never a checkbox. */
export function fieldsFromApi(def) {
  return entriesOf(def).map(oneField).filter(Boolean);
}

/** API field wins. A DOM field is kept only when the API has no field with that label. */
export function mergeFields(apiFields, domFields) {
  const seen = new Set(apiFields.map((f) => norm(f.label)));
  return [...apiFields, ...domFields.filter((f) => !seen.has(norm(f.label)))];
}

/** Read-only public posting query. `fetchImpl` is for tests; the default is global fetch. */
export async function fetchFormDefinition(href, fetchImpl = globalThis.fetch) {
  const u = new URL(href);
  const parts = u.pathname.split("/").filter(Boolean);
  if (u.hostname !== "jobs.ashbyhq.com" || parts.length < 2) return [];
  const res = await fetchImpl("https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operationName: "ApiJobPosting",
      variables: { organizationHostedJobsPageName: parts[0], jobPostingId: parts[1] },
      query: QUERY,
    }),
  });
  if (!res.ok) return [];
  const json = await res.json();
  const posting = json?.data?.jobPosting;
  return posting ? fieldsFromApi(posting) : [];
}
