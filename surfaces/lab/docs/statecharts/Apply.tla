---- MODULE Apply ----
\* One job's application, across four layers that each hold state:
\*   the core's run record (rec, runs, sends), the page on screen (screen), the browser's own memory (mem),
\*   and the world (day, store). FIXED = the behaviour since commit 87ed16a; FALSE = before it.
EXTENDS Naturals
CONSTANT FIXED

VARIABLES rec, runs, sends, screen, mem, day, fresh
vars == <<rec, runs, sends, screen, mem, day, fresh>>

Init ==
  /\ rec = "none" /\ runs = 0 /\ sends = 0
  /\ screen = "open" /\ mem = FALSE /\ day = 1 /\ fresh = FALSE

\* What a page shows when it is drawn from what it knows.
Drawn(r, m) ==
  IF FIXED THEN (IF r = "sent" THEN "sent" ELSE IF r = "opened" THEN "submit" ELSE "open")
  ELSE (IF r = "sent" THEN "sent" ELSE IF m \/ r = "opened" THEN "submit" ELSE "open")

\* You press "Open the job page".
YouOpen ==
  /\ screen = "open"
  /\ IF FIXED
       THEN \* the newest run is reused until sent; a sent job only shows the page again
            /\ rec' = IF rec = "sent" THEN "sent" ELSE "opened"
            /\ runs' = IF runs = 0 THEN 1 ELSE runs
       ELSE \* a run per day: on a new day a second record is started
            /\ rec' = "opened"
            /\ runs' = IF runs = 0 \/ fresh THEN runs + 1 ELSE runs
  /\ mem' = TRUE
  /\ screen' = IF rec' = "sent" THEN "sent" ELSE "submit"
  /\ fresh' = FALSE
  /\ UNCHANGED <<sends, day>>

\* You press "Yes, I submitted it". The core accepts it only for an opened, unsent run.
YouSaySent ==
  /\ screen = "submit"
  /\ IF rec = "opened"
       THEN rec' = "sent" /\ sends' = sends + 1 /\ screen' = "sent"
       ELSE \* the core refuses; before the fix the bridge answered 200 and the page said "Sent"
            /\ UNCHANGED <<rec, sends>>
            /\ screen' = IF FIXED THEN Drawn(rec, mem) ELSE "sent"   \* fixed: the refusal is said, and the page redrawn from the record
  /\ UNCHANGED <<runs, mem, day, fresh>>

\* You open the job page again after it was sent (before the fix this could prepare and send once more).
YouOpenAgain ==
  /\ screen = "sent"
  /\ IF FIXED
       THEN UNCHANGED <<rec, runs, sends, screen>>
       ELSE /\ fresh = TRUE
            /\ rec' = "opened" /\ runs' = runs + 1 /\ screen' = "submit"
            /\ UNCHANGED sends
  /\ UNCHANGED <<mem, day, fresh>>

\* You reload the page: it is drawn again from what it knows.
YouReload == screen' = Drawn(rec, mem) /\ UNCHANGED <<rec, runs, sends, mem, day, fresh>>

\* A new day starts.
NextDay == day = 1 /\ day' = 2 /\ fresh' = TRUE /\ UNCHANGED <<rec, runs, sends, screen, mem>>

\* The app starts on a fresh data store (a new folder, another computer); the browser keeps its memory.
FreshStore ==
  /\ rec /= "none"
  /\ rec' = "none" /\ runs' = 0 /\ sends' = 0
  /\ UNCHANGED <<screen, mem, day, fresh>>   \* a page left open is not redrawn by itself

Next == YouOpen \/ YouSaySent \/ YouOpenAgain \/ YouReload \/ NextDay \/ FreshStore

\* ---- the rules you read ----
\* The page says "Sent" only when the record says sent.
SentIsTrue == screen = "sent" => rec = "sent"
\* "Did you press Submit?" shows only for an application the record has opened.
SubmitStepIsTrue == screen = "submit" => rec \in {"opened", "sent"}
\* One job has one application record.
OneRecord == runs <= 1
\* One job is marked sent at most once.
SentOnce == sends <= 1
====
