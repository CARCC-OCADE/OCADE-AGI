# Companion real-machine tests

Hosted runners cannot prove these. Run them on a physical or virtual machine before release.

- Install from the one-time installer on a clean Windows 11 machine (no Python installed).
- Install on a clean macOS machine and grant Accessibility and Screen Recording permissions.
- Install on a clean Ubuntu desktop with a tray host (AppIndicator / StatusNotifier).
- Pair with a live website account using a 6-digit code.
- Run a task that opens a desktop application and types into it.
- Press STOP during a running task; confirm the engine halts.
- Use Take Over; confirm the agent yields control.
- Disconnect the network mid-task; confirm reconnection and task recovery.
- Update to a newer companion build; confirm the running task survives or is recorded as recovered.
- Uninstall; confirm no OCADE service or tray entry remains.
