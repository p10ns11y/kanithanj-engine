# make cv: build + verify the CV into a versioned dir. Idempotent: same inputs -> same v<N>, no rebuild.
# Real data stays local (default path below); the repo only ships cv/fixtures/cv.synthetic.json.
KANITHANJ ?= cargo run -q -p kanithanj-cli --
CV_DATA ?= $(HOME)/.kanithanj/cv/cv.json
CV_OUT ?= $(HOME)/.kanithanj/cv/out
CV_TEMPLATE ?= ledger
CV_W ?= SI

.PHONY: cv
cv:
	$(KANITHANJ) cv release --data "$(CV_DATA)" --out "$(CV_OUT)" --template "$(CV_TEMPLATE)" --w "$(CV_W)"
	report=$$(mktemp) && $(KANITHANJ) cv verify "$(CV_OUT)/$$(cat "$(CV_OUT)/LATEST")/cv.pdf" \
	  --data "$(CV_DATA)" --template "$(CV_TEMPLATE)" --w "$(CV_W)" --report "$$report" && rm -f "$$report"
