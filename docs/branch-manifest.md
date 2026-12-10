# Branch manifest

Taken 2026-12-10T19:37:20Z from `git ls-remote` and `git worktree list`.

## Remote branches

```
64c79765049636deb852bcf91c80090eb001482c  CARCC-OCADE-patch-1
41d0e0425e3aa12196e595e954c975ecb91773f6  CARCC-OCADE-patch-2
d7d20c97796fde200102f757234da615e90c1701  claude/admiring-mccarthy-sep7hm
94946d357955a1ce5a13e2b861c163ee2f517967  claude/cool-carson-2yhcaz
0d92d2dbbad29226bb0ef0771c58e3f67afa0dcf  claude/eager-pascal-gb4nd7
9342286a0fd4c78ff349efe26f63455b117dcfa5  claude/eloquent-rubin-11ersh
fbd3c2b04191e37266b14c1f2ebaa4d874af0272  claude/great-bohr-9m39w0
4614f9021850e97057d8b1e9b7c28b13ce024810  claude/great-cori-x2ynz2
824839e374a733439cc2df1a9674c07daec3c519  claude/modest-faraday-7oaojj
19edf25e1c1c5b3e9b6d777c7e909ebeb5470b70  codex/ocade-carcc-documents
327d524f130078616e337bbc96707882a39759f2  dependabot/cargo/apps/bootstrap-installer/src-tauri/dirs-7.0.0
f782e389a850d99dcc02994f3288f6592e2ff330  dependabot/cargo/apps/bootstrap-installer/src-tauri/thiserror-2.0.21
ff98a1653a8ec9e4e5b92e460bca3042e1eda93b  dependabot/cargo/apps/bootstrap-installer/src-tauri/which-8.0.6
2d95a1b97232b91ccb5e8cac05d8d3faf921aec3  dependabot/cargo/apps/bootstrap-installer/src-tauri/windows-sys-0.101.0
4b8137ab5bf85dd195604a5f713b350e6794a407  dependabot/github_actions/actions-minor-patch-538ee4b2b4
f4e727d16054c66f0310d919bb997a67befcf3c8  dependabot/github_actions/actions/upload-artifact-7.0.2
4b24575b2934f3b419e8dde7efc99091119f710e  dependabot/github_actions/cachix/install-nix-action-32.1.0
fa12e80b606f9aaa3b6997ccd4828130f2d48101  dependabot/github_actions/github/codeql-action/analyze-915412ff23e8b7659517e607487dbeae018f2934
5fb450a964854d54557b557d2c6d61161999ba42  dependabot/github_actions/github/codeql-action/init-915412ff23e8b7659517e607487dbeae018f2934
ba38d90b57d5f3442e741bd83c7f048d34c90019  dependabot/npm_and_yarn/apps/desktop/dompurify-3.5.0
4ca1af45e14b2bd1d0353a0878e738da211f7b64  dependabot/npm_and_yarn/chalk-6.0.1
f9f2d4d5b889dd9f633b42b33f0fa4ab683f8658  dependabot/npm_and_yarn/https-proxy-agent-9.1.0
1a1c8756e122e5d8a49150240fd40cec323f5b0e  dependabot/npm_and_yarn/indent-string-6.0.0
c4202e73e6bc1cc7b77572e5882ee91cb018d0fc  dependabot/npm_and_yarn/tailwindcss-4.3.5
0be9b4eee06f622b5717db55c2c6624baa053be5  dependabot/npm_and_yarn/tanstack/react-query-5.108.2
0815942ed00f804215537d67cbf6f7415002adae  fix/ocade-branding-and-license-path
0d92d2dbbad29226bb0ef0771c58e3f67afa0dcf  fix/production-verification
9f6242b8a939002dfa8fce7856db3f0f710a5048  main
```

## Local branches and worktrees

```
* claude/cool-carson-2yhcaz 94946d35 ci: manual deploy workflow for ocade-in-site (workers.dev only)
+ wt/comp                   9a663f26 docs: CRM-10 uninstaller exists; task transport and MFA UI done
+ wt/route                  45484537 Add e2e model routing tests, live Gemini check and workflow
+ wt/site                   9a663f26 docs: CRM-10 uninstaller exists; task transport and MFA UI done
/home/user/ocade-agi  94946d35 [claude/cool-carson-2yhcaz]
/home/user/wt-comp    9a663f26 [wt/comp]
/home/user/wt-route   45484537 [wt/route]
/home/user/wt-site    9a663f26 [wt/site]
```

## What was and was not deleted

- The container of the earlier session is gone. Its local branches (`worktree-agent-*`, `feat/*`, `fix/*`, `docs/*`,
  `verify/*`, `audit/*`, `ci/*`, `licence/*`, `test/*`, `rls-pending-tests`, `claude/account-delete-hardening`,
  `claude/model-registry-routing*`, `claude/ocade-backend-pending`, `claude/rebrand-pass`, `claude/site-ux-pass`,
  `claude/cool-carlson-2yhcaz`) and worktrees were never pushed. They do not exist on the remote and cannot be
  recovered. Work that lived only there (`fix/baseline-red` 8 uncommitted files, `worktree-agent-a4c4a6a2322eb8a83`)
  was redone from the requirements (see `docs/test-baseline.md`, `supabase/migrations-pending/README.md`).
- Nothing was deleted on the remote. The branches below belong to other sessions or bots and are kept:
  `claude/admiring-mccarthy-sep7hm`, `claude/eager-pascal-gb4nd7`, `claude/eloquent-rubin-11ersh`,
  `claude/great-bohr-9m39w0`, `claude/great-cori-x2ynz2`, `claude/modest-faraday-7oaojj`,
  `fix/production-verification`, `fix/ocade-branding-and-license-path`, `codex/ocade-carcc-documents`,
  `CARCC-OCADE-patch-1`, `CARCC-OCADE-patch-2`, 14 `dependabot/*`.
- `.github/workflows` is untouched. Old commits keep their earlier trailers (pushed history is not rewritten).
