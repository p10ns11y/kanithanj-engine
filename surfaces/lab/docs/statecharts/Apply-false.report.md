# Apply

TLC reached more states than the chart budget of 500, so the chart draws only the bug paths: 6 states and 8 arrows.
The chart does not draw 1 steps that stay in one chart state.
The step you open the job page changes Page and Record at the same time.
The step you say you sent it changes Page and Record at the same time.
The step you open it again after sending changes Page and Record at the same time.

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

## OneRecord breaks
The shortest path has 4 steps:
0. Page Open the job page, Record Nothing recorded
1. you open the job page: Page Did you press Submit?, Record Opened
2. you say you sent it: Page Sent, Record Sent
3. a new day starts: Page Sent, Record Sent
4. you open it again after sending: Page Did you press Submit?, Record Opened

## SentOnce breaks
The shortest path has 5 steps:
0. Page Open the job page, Record Nothing recorded
1. you open the job page: Page Did you press Submit?, Record Opened
2. you say you sent it: Page Sent, Record Sent
3. a new day starts: Page Sent, Record Sent
4. you open it again after sending: Page Did you press Submit?, Record Opened
5. you say you sent it: Page Sent, Record Sent
