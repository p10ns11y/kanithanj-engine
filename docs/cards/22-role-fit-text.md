# c22 role fit from posting text (size high)

G: role_fit reads the posting description, not only the title. Public/synthetic fixtures only.

## Plan
1. `Posting.description: Option<String>` (serde default, skipped when None, so stored and golden outputs stay the same).
2. Ingest carries `desc` from the pull (Ashby `descriptionPlain`, Greenhouse `content` unescaped); HTML tags stripped.
3. weights.json `skill_vocab`: id -> aliases for common stack terms that are not in his public profile (Go, Java, Kotlin, ...). Profile public Skill nodes give his side (aliases).
4. role_fit with a description: mentioned = every vocab or profile skill whose alias appears as a whole word in title + description; fit = mentioned skills he has / mentioned skills. No skill mentioned: fall back to the title family rule. Trace basis lists matched and missing skills.
5. Tests: synthetic descriptions (all-match, half-match, no-skill fallback, word boundary "go" vs "good", HTML stripping); ingest keeps the description.

## Flaw check (second pass, same model, no second family available)
- "go" as a word matches "let's go" / "go to market". Caught by the fallback test in BUILD: bare "go" removed; aliases are "golang", "go,", "go/", "(go)", "go and", "in go". Remaining risk logged as a gap.
- Boilerplate (benefits, EEO) mentions no skills, so it does not dilute fit. OK.
- A description listing 20 skills punishes broad postings: fit is a share, so yes. Logged as gap; nice-to-have vs required is not parsed.
- "react" matches "reactive"? Whole-word match prevents it. Test it.
- c++ / c# / node.js have non-word chars: match with explicit boundaries (start/space/punct), not `\b`. Test c++.
- Private data: descriptions are public employer text; the fixture is a small public subset. Gate 8 exempts verbatim third-party text files only.
