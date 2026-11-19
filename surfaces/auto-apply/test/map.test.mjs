import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, norm } from "../lib/map.mjs";

const answers = {
  fields: { name: "Alex Sample", email: "a@example.test", location: "Stockholm, Sweden", "work authorization": "Yes" },
  resume: "Sample-CV.pdf",
  leave_blank: ["phone"],
};
const f = (label, required, kind = "text", options) => ({ label, required, kind, options });

test("norm strips stars, punctuation, case", () => {
  assert.equal(norm("  Legally authorized to work?* "), "legally authorized to work");
});

test("every field mapped -> plan, no stops", () => {
  const r = plan([f("Name", true), f("Email", true, "email"), f("Resume", true, "file"), f("Phone", false, "tel"),
    f("Location", true), f("Work authorization", true, "radio", ["Yes", "No"])], answers, { cv: "/tmp/cv.pdf" });
  assert.deepEqual(r.stops, []);
  assert.equal(r.steps.length, 5);
  assert.deepEqual(r.steps.find((s) => s.kind === "file"), { label: "Resume", kind: "file", file: "/tmp/cv.pdf" });
  assert.equal(r.steps.find((s) => s.label === "Work authorization").value, "Yes");
});

test("required question with no answer stops and names it", () => {
  const r = plan([f("Name", true), f("Are you open to relocate to Mars?", true)], answers, { cv: "/x.pdf" });
  assert.equal(r.stops.length, 1);
  assert.match(r.stops[0], /required field unmapped: "Are you open to relocate to Mars\?"/);
});

test("unexpected optional field also stops (no guessing)", () => {
  const r = plan([f("Name", true), f("Pronouns", false)], answers, { cv: "/x.pdf" });
  assert.match(r.stops.join(), /unexpected field: "Pronouns"/);
});

test("radio answer not among options stops", () => {
  const r = plan([f("Work authorization", true, "radio", ["Ja", "Nej"])], answers, { cv: "/x.pdf" });
  assert.match(r.stops.join(), /option/);
});

test("required checkbox (consent) is never auto-ticked", () => {
  const r = plan([f("I consent to a background check", true, "checkbox")], answers, { cv: "/x.pdf" });
  assert.match(r.stops.join(), /consent|checkbox/);
});

test("linkedin and other url answers are written as https", () => {
  const a = { fields: { linkedin: "http://linkedin.com/in/alex-sample", website: "http://jobs.example.test/a", name: "Alex Sample" } };
  const r = plan([f("LinkedIn", true, "url"), f("Website", true, "url"), f("Name", true)], a, { cv: "/x.pdf" });
  assert.equal(r.stops.length, 0);
  assert.equal(r.steps.find((s) => s.label === "LinkedIn").value, "https://www.linkedin.com/in/alex-sample");
  assert.equal(r.steps.find((s) => s.label === "Website").value, "https://jobs.example.test/a");
  assert.equal(r.steps.find((s) => s.label === "Name").value, "Alex Sample");
});

test("missing CV for a file field stops", () => {
  const r = plan([f("Resume", true, "file")], { fields: {} }, {});
  assert.match(r.stops.join(), /CV/);
});
