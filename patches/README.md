# Maintained dependency compatibility patches

`@mapbox/node-pre-gyp@1.0.11.patch` adapts its archive extraction calls to the
locked, security-patched tar 8 API. Both downloaded streams and local archives
provide an explicit input and await extraction before reporting completion.
The archive library's path validation remains active.

The original stream API failed reproducibly in the Windows native installer.
The regression tests exercise the installed public CLI with a real archive and
a corrupt archive. Live Windows verification additionally fetched the genuine
get-windows prebuilt, staged it and observed native window enumeration without
recording window titles or other raw window metadata.

This patch modifies an inherited BSD-3-Clause dependency. Its original license
and attribution remain applicable; CARCC does not claim exclusive ownership of
the upstream component. Keep the patch hash in pnpm-lock.yaml and rerun native
installation and archive tests when changing either dependency.

The unchanged mandatory upstream terms are retained in [node-pre-gyp.NOTICE](node-pre-gyp.NOTICE).
