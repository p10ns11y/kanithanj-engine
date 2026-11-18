# make cv: build + verify the CV into a versioned dir. Idempotent: same inputs -> same v<N>, no rebuild.
# The default data file is the fictional fixture, which validates. A local file overrides it:
#   make cv CV_DATA=$HOME/.kanithanj/cv/cv.json
KANITHANJ ?= cargo run -q -p kanithanj-cli --
CV_DATA ?= cv/fixtures/cv.release.json
CV_OUT ?= $(HOME)/.kanithanj/cv/out
CV_TEMPLATE ?= ledger
CV_W ?= SI

.PHONY: cv
# cv release = cv build + cv verify (a PDF only lands in v<N>/ after every gate passes), so no second verify.
cv:
	$(KANITHANJ) cv release --data "$(CV_DATA)" --out "$(CV_OUT)" --template "$(CV_TEMPLATE)" --w "$(CV_W)"
