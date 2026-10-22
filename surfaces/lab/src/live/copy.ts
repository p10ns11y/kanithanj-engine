// Copy values (KSP-55 live). Pure: a pack value -> the text the Copy button puts on the clipboard, plus the internal
// notes that were taken out. Notes stay visible in the UI as a warning; they are never pasted into a form or a note.
// Internal notes: lines that start with "Pending", lines wholly in (...) or [...], any [BRACKETED NOTE], and
// parentheticals that talk to the operator (check / verify / confirm / he / his / him ...).
const NOTE_LINE = /^\s*(?:pending\b|\(.*\)\s*$|\[.*\]\s*$)/i;
const OPERATOR = /\b(?:check|verify|verified|confirm|confirmed|pending|honest|commits? to|before use|not in the note|if optional|leave (?:it )?blank|automated|he|his|him|himself|same [\w\s]+ as the)\b/i;

export interface Copyable { text: string; notes: string[] }

export function copyable(value: string): Copyable {
  const notes: string[] = [];
  const kept: string[] = [];
  for (const line of value.split(/\r?\n/)) {
    if (NOTE_LINE.test(line)) { notes.push(line.trim()); continue; }
    let l = line.replace(/\s*\[[^\]\n]+\]/g, (m) => { notes.push(m.trim()); return ''; });
    l = l.replace(/\s*\(([^()\n]*)\)/g, (m, inner: string) => (OPERATOR.test(inner) ? (notes.push(m.trim()), '') : m));
    kept.push(l.replace(/\s+([.,;:])$/, '$1').trimEnd());
  }
  const text = kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, notes };
}
