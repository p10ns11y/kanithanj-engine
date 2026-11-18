# Apply

TLC reached 17 states and 46 steps. The chart draws 6 states and 9 arrows.
The chart does not draw 23 steps that stay in one chart state.
The step you open the job page changes Page and Record at the same time.
The step you say you sent it changes Page and Record at the same time.

## SubmitStepIsTrue breaks
The shortest path has 2 steps:
0. Page Open the job page, Record Nothing recorded
1. you open the job page: Page Did you press Submit?, Record Opened
2. the app starts on a fresh data store: Page Did you press Submit?, Record Nothing recorded

## SentIsTrue breaks
The shortest path has 3 steps:
0. Page Open the job page, Record Nothing recorded
1. you open the job page: Page Did you press Submit?, Record Opened
2. you say you sent it: Page Sent, Record Sent
3. the app starts on a fresh data store: Page Sent, Record Nothing recorded

## Rules that hold
OneRecord, SentOnce
