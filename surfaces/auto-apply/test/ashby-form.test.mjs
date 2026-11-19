import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchFormDefinition, fieldsFromApi, mergeFields } from "../lib/ashby-form.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(join(here, "../fixtures/ashby-form-api.json"), "utf8"));

test("ValueSelect yes/no, MultiValueSelect, and required text come from the posting API", () => {
  const dom = [
    { label: "Are you authorized to work here?", required: false, kind: "checkbox" },
    { label: "Which languages do you use?", required: false, kind: "checkbox" },
    { label: "Preferred name", required: false, kind: "text" },
    { label: "How did you hear about this role?", required: false, kind: "text" },
  ];
  const fields = mergeFields(fieldsFromApi(fixture), dom);
  const by = (label) => fields.find((f) => f.label === label);
  const yes = by("Are you authorized to work here?");
  assert.equal(yes.kind, "select");
  assert.notEqual(yes.kind, "checkbox");
  assert.equal(yes.required, true);
  assert.deepEqual(yes.options, ["Yes", "No"]);
  const multi = by("Which languages do you use?");
  assert.equal(multi.kind, "multi");
  assert.deepEqual(multi.options, ["Rust", "Go"]);
  const name = by("Preferred name");
  assert.equal(name.kind, "text");
  assert.equal(name.required, true);
  assert.equal(by("How did you hear about this role?").kind, "text");
  assert.equal(fields.length, 4);
});

test("the posting query is a read and does not submit", async () => {
  let sent;
  const fields = await fetchFormDefinition(
    "https://jobs.ashbyhq.com/synthco/11111111-1111-4111-8111-111111111111/application",
    async (url, init) => {
      sent = { url, method: init.method, body: JSON.parse(init.body) };
      return { ok: true, json: async () => ({ data: { jobPosting: fixture } }) };
    },
  );
  assert.equal(sent.method, "POST");
  assert.equal(sent.url, "https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiJobPosting");
  assert.equal(sent.body.operationName, "ApiJobPosting");
  assert.equal(sent.body.query.includes("submit"), false);
  assert.equal(fields.find((f) => f.label === "Preferred name").required, true);
});
