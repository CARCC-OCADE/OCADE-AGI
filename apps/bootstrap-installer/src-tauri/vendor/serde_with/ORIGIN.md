serde_with 3.25.0 from crates.io, SHA-256
56cb1ca7c93ae63d6439b5250f6b6b040f7e121f32e5dd2f5d523dd4149b3204.
Upstream src and licenses are unchanged. The normalized Cargo manifest omits
tests, dev dependencies and chrono integration (RUSTSEC-2026-0543).
Refresh from the upstream crate when updating Tauri and remove the patch
once its resolved dependency graph no longer pulls in chrono.
