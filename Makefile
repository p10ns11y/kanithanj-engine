# make cv: build + verify the CV into a versioned dir. Idempotent: same inputs -> same v<N>, no rebuild.
# Real data stays local (default path below); the repo only ships fictional fixtures (cv/fixtures/).
# Once, before the first build: python3 -m venv .venv && .venv/bin/pip install -r contract/check/requirements.txt
# See cv/SINGLE-SOURCE.md.
KANITHANJ ?= cargo run -q -p kanithanj-cli --
CV_DATA ?= $(HOME)/.kanithanj/cv/cv.json
CV_OUT ?= $(HOME)/.kanithanj/cv/out
CV_TEMPLATE ?= ledger
CV_W ?= SI

.PHONY: cv
# cv release = cv build + cv verify (a PDF only lands in v<N>/ after every gate passes), so no second verify.
cv:
	$(KANITHANJ) cv release --data "$(CV_DATA)" --out "$(CV_OUT)" --template "$(CV_TEMPLATE)" --w "$(CV_W)"
