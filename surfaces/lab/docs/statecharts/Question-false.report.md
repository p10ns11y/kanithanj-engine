# Question

TLC reached 65 states and 403 steps. The chart draws 8 states and 30 arrows.
The chart does not draw 34 steps that stay in one chart state.
The view hides 117 steps, so the chart does not draw them.

## YesMeansWhatYouRead breaks
The shortest path has 3 steps:
0. No question waits; A shows nothing; B shows nothing
1. you press Not true in a tab: A question waits; A shows the question; B shows nothing
2. you press Not true in a tab: A question waits; A shows an old question; B shows the question
3. you say yes and a fact is rejected: No question waits; A shows nothing; B shows an old question
