---- MODULE Question ----
\* The core holds one waiting question at a time ("Mark F as not true? This is final."). Two tabs (A, B) each show
\* the question they last read. A yes rejects the fact the core is asking about at that moment.
\* FIXED = since commit 87ed16a: before a yes is sent, the tab reads the core again and sends it only if the waiting
\* question is still the one it shows; otherwise it shows the new one. FALSE = before: the yes went straight in.
EXTENDS Naturals
CONSTANT FIXED
Tabs == {"A", "B"}
Facts == {"f1", "f2"}
None == "none"

VARIABLES q, shown, rejected, wrong
vars == <<q, shown, rejected, wrong>>

Init == q = None /\ shown = [t \in Tabs |-> None] /\ rejected = {} /\ wrong = FALSE

\* In tab t you press "Not true" on fact f: the core asks (a new question replaces one that was waiting).
YouAsk(t, f) ==
  /\ f \notin rejected
  /\ q' = f /\ shown' = [shown EXCEPT ![t] = f]
  /\ UNCHANGED <<rejected, wrong>>

\* In tab t you press "Yes" on the question that tab shows.
YouSayYes(t) ==
  /\ shown[t] /= None
  /\ IF FIXED /\ q /= shown[t]
       THEN \* the question changed: show the new one; nothing is rejected
            /\ shown' = [shown EXCEPT ![t] = q] /\ UNCHANGED <<q, rejected, wrong>>
       ELSE IF q = None
         THEN shown' = [shown EXCEPT ![t] = None] /\ UNCHANGED <<q, rejected, wrong>>
         ELSE /\ rejected' = rejected \cup {q}
              /\ wrong' = (wrong \/ q /= shown[t])
              /\ q' = None
              /\ shown' = [shown EXCEPT ![t] = None]

\* In tab t you press "No, keep it".
YouSayNo(t) ==
  /\ shown[t] /= None
  /\ q' = IF q = shown[t] THEN None ELSE q
  /\ shown' = [shown EXCEPT ![t] = None]
  /\ UNCHANGED <<rejected, wrong>>

\* Tab t draws the core's screen again.
TabRefreshes(t) == shown' = [shown EXCEPT ![t] = q] /\ UNCHANGED <<q, rejected, wrong>>

Next ==
  \/ \E t \in Tabs, f \in Facts : YouAsk(t, f)
  \/ \E t \in Tabs : YouSayYes(t) \/ YouSayNo(t) \/ TabRefreshes(t)

\* ---- the rule you read ----
\* A yes only ever rejects the fact whose question you read in that tab.
YesMeansWhatYouRead == ~wrong
====
