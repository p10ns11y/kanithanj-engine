// Pure mapping: form fields (as read from the page) + approved pack answers -> fill steps or stops.
// Never guesses: anything not explicitly answered or explicitly left blank is a stop.

export const norm = (s) => String(s).toLowerCase().replace(/[*?!:()\[\].,"']/g, " ").replace(/\s+/g, " ").trim();

// LinkedIn and any http URL written into an answer go out as https.
export function httpsUrl(value) {
  const s = String(value).trim();
  const linkedin = s.match(/^(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(\S+)$/i);
  if (linkedin) return `https://www.linkedin.com/${linkedin[1]}`;
  if (/^http:\/\//i.test(s)) return `https://${s.slice(7)}`;
  return s;
}

const words = (s) => ` ${norm(s)} `;
const RESUME = ["resume", "cv", "resume cv"];

function matchKey(label, keys) {
  const L = words(label);
  return keys
    .filter((k) => L.includes(` ${norm(k)} `))
    .sort((a, b) => norm(b).length - norm(a).length)[0];
}

/**
 * @param fields [{label, required, kind: text|email|url|tel|textarea|select|radio|checkbox|file, options?}]
 * @param answers {fields: {key: value}, resume?: string, leave_blank?: string[]}
 * @param opts {cv?: absolute path of the CV to upload}
 */
export function plan(fields, answers, opts = {}) {
  const keys = Object.keys(answers.fields || {});
  const blank = answers.leave_blank || [];
  const steps = [];
  const stops = [];
  for (const f of fields) {
    const q = JSON.stringify(f.label);
    if (f.kind === "file" && matchKey(f.label, RESUME)) {
      if (!opts.cv) stops.push(`CV missing for file field ${q}`);
      else steps.push({ label: f.label, kind: "file", file: opts.cv });
      continue;
    }
    if (f.kind === "checkbox") {
      stops.push(`checkbox ${q} (consent-type): needs you, never auto-ticked`);
      continue;
    }
    const k = matchKey(f.label, keys);
    if (!k) {
      if (matchKey(f.label, blank)) {
        if (f.required) stops.push(`required field ${q} is on the leave-blank list`);
        continue;
      }
      stops.push(f.required ? `required field unmapped: ${q}` : `unexpected field: ${q}`);
      continue;
    }
    const raw = String(answers.fields[k]);
    const value = f.kind === "radio" || f.kind === "select" || f.kind === "multi" ? raw : httpsUrl(raw);
    if ((f.kind === "radio" || f.kind === "select" || f.kind === "multi") && !(f.options || []).some((o) => norm(o) === norm(raw))) {
      stops.push(`answer for ${q} is not one of the form's option(s) [${(f.options || []).join(" / ")}]`);
      continue;
    }
    steps.push({ label: f.label, kind: f.kind, key: k, value });
  }
  return { steps, stops };
}
