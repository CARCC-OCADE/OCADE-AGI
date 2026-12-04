# Secret scanning review

Reviewed 2026-12-04 using checksum-verified Gitleaks 8.30.1 and independent provider-prefix scanning.
Default Gitleaks rules remain enabled. No directory, test suite, rule or commit is blanket-excluded.

The initial history scan reported 1,012 findings. Review identified 621 public GitBook image-download
UUID occurrences in two reference documents. Exact public identifier patterns and historical
fingerprints account for these; these URLs do not authenticate an account or permit asset writes.

The remaining 391 findings were reviewed by source context and exact occurrence. They comprise
synthetic test fixtures, recorded model/prompt-cache identifiers, public configuration identifiers,
source-code lexical false positives, public integration IDs and documentation examples. Context
review included all 130 otherwise unresolved unique candidate values. The two PEM detections fail
private-key parsing and occur in deliberately invalid parser/redaction test text. The JWT fixture
contains only the public example subject `1234567890`; no live authentication is claimed for it.

The browser DocSearch key's live ACL was independently read: `search`, `listIndexes`, `settings`,
and `browse`, with no write or administrative permissions. It is an intentionally public read key.
The inherited external index identifier is retained because the renamed index returned HTTP 404;
the actual provider resource returned HTTP 200. Provisioning a CARCC-owned index remains a release
infrastructure task. A public voice ID and four public OAuth client IDs are not client secrets.

The historical allowlist contains 413 unique fingerprints across reviewed occurrences; multiple
findings can share one fingerprint. Each includes the original commit, path, rule and line.
A new commit or changed value is scanned again. Future findings require their own review.
Raw candidate values, scanner reports and private review receipts are retained outside this
repository. They are not included in public verification artifacts.

A clear scanner run is a scoped result, not proof that no unknown secret can exist. Publication
also requires reviewing the actual staged changes, personal data and final committed history.
