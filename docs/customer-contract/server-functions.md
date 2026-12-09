# Live server-function table (ocade-web)

Extracted from the saved `ocade-web` bundle (`createServerFn` declarations, one row per unique name, method, and auth middleware). Bundle line numbers refer to the saved file, not its content. Server functions are invoked over `POST`/`GET /_serverFn/<id>` (client stub `createSsrRpc`, the hash ids are not secrets).

| Server function | Method | Auth middleware | Input validator | Bundle lines (first) | Module |
|---|---|---|---|---|---|
| `listAccountAccess` | GET | requireSession | yes | 991 | access.functions |
| `grantAccountAccess` | POST | requireAssurance(aal2) | yes | 999 | access.functions |
| `revokeAccountAccess` | POST | requireAssurance(aal2) | yes | 1006 | access.functions |
| `readJarvisExecution` | GET | requireSession | no | 1023 | access.functions |
| `setJarvisExecution` | POST | requireAssurance(aal2) | yes | 1029 | access.functions |
| `listAccountDevices` | GET | requireSession | yes | 1035 | access.functions |
| `removeAccountDevice` | POST | requireAssurance(aal2) | yes | 1041 | access.functions |
| `readOfflineRelease` | GET | requireSession | no | 1289 | installation, offline-release.functions |
| `readJarvisState` | GET | requireSession | yes | 1431 | jarvis.functions, use |
| `createJarvisConversation` | POST | requireSession | yes | 1432 | jarvis.functions, use |
| `jarvisConversationExists` | GET | requireSession | yes | 1434 | jarvis.functions, use |
| `startJarvisTask` | POST | requireSession | yes | 1436 | jarvis.functions, use |
| `updateJarvisTask` | POST | requireSession | yes | 1450 | jarvis.functions, use |
| `queueJarvisAction` | POST | requireSession | yes | 1471 | jarvis.functions, use |
| `readJarvisTask` | GET | requireSession | yes | 1476 | jarvis.functions, use |
| `readJarvisAction` | GET | requireSession | yes | 1477 | jarvis.functions, use |
| `cancelJarvisAction` | POST | requireSession | yes | 1479 | jarvis.functions, use |
| `decideJarvisAction` | POST | requireSession | yes | 1481 | jarvis.functions, use |
| `setJarvisPermission` | POST | requireSession | yes | 1490 | jarvis.functions, use |
| `readJarvisEnrollment` | GET | requireSession | yes | 1502 | jarvis.functions, use |
| `approveJarvisDevice` | POST | requireAssurance(aal2) | yes | 1514 | jarvis.functions, use |
| `declineJarvisDevice` | POST | requireSession | yes | 1523 | jarvis.functions, use |
| `revokeJarvisDevice` | POST | requireSession | yes | 1524 | jarvis.functions, use |
| `setJarvisBackground` | POST | requireSession | yes | 1529 | jarvis.functions, use |
| `stopAllJarvis` | POST | requireSession | no | 1534 | jarvis.functions, use |
| `readJarvisDocs` | POST | requireSession | yes | 1540 | jarvis.functions, use |
| `rememberJarvis` | POST | requireSession | yes | 1545 | jarvis.functions, use |
| `scheduleJarvis` | POST | requireSession | yes | 1552 | jarvis.functions, use |
| `removeJarvisSchedule` | POST | requireSession | yes | 1566 | jarvis.functions, use |
| `forgetJarvis` | POST | requireSession | yes | 1567 | jarvis.functions, use |
| `readJarvisFrame` | GET | requireSession | yes | 1568 | jarvis.functions, use |
| `allocateOfflineUsage` | POST | requireSession | yes | 5692 | offline-usage.functions |
| `reconcileOfflineUsage` | POST | requireSession | yes | 5779 | offline-usage.functions |
| `closeOfflineUsageForRevokedDevice` | POST | requireSession | yes | 5815 | offline-usage.functions |
| `listConversations` | GET | requireSession | no | 24675 | ocade.functions, router |
| `deleteConversation` | POST | requireSession | yes | 24685 | ocade.functions, router |
| `createConversation` | POST | requireSession | yes | 24696 | ocade.functions, router |
| `updateConversation` | POST | requireSession | yes | 24722 | ocade.functions, router |
| `deleteAllConversations` | POST | requireSession | no | 24737 | ocade.functions, router |
| `listMessages` | GET | requireSession | yes | 24750 | ocade.functions, router |
| `deleteMessage` | POST | requireSession | yes | 24760 | ocade.functions, router |
| `deleteMessagesFrom` | POST | requireSession | yes | 24770 | ocade.functions, router |
| `appendOcadeMessage` | POST | requireSession | yes | 24786 | ocade.functions, router |
| `readRecoveryCodes` | GET | requireSession | no | 24976 | recovery.functions, router |
| `issueRecoveryCodes` | POST | requireAssurance(HIGH_RISK, { firstSetup: true }) | no | 24990 | recovery.functions, router |
| `redeemRecoveryCode` | POST | requireSupabaseAuth | yes | 25017 | recovery.functions, router |
| `exportMyAccountData` | POST | requireAssurance(aal2) | no | 36478 | account-data.functions, router |
| `acquireGenerationPermit` | POST | requireSession | yes | 43997 | router, usage.functions |
| `finalizeGenerationPermit` | POST | requireSession | yes | 44011 | router, usage.functions |
| `releaseGenerationPermit` | POST | requireSession | yes | 44016 | router, usage.functions |
| `readCommercialUsage` | GET | requireSession | no | 44029 | router, usage.functions |
| `readMyStaff` | GET | requireSession | no | 44096 | router, staff.functions |
| `listStaff` | GET | requireSession | no | 44097 | router, staff.functions |
| `grantStaff` | POST | requireAssurance(aal2) | yes | 44098 | router, staff.functions |
| `setStaffPermissions` | POST | requireAssurance(aal2) | yes | 44110 | router, staff.functions |
| `revokeStaff` | POST | requireAssurance(aal2) | yes | 44116 | router, staff.functions |
| `withdrawStaffInvite` | POST | requireAssurance(aal2) | yes | 44120 | router, staff.functions |
| `transferOwnership` | POST | requireAssurance(aal2) | yes | 44124 | router, staff.functions |
| `grantUnlimited` | POST | requireAssurance(aal2) | yes | 44130 | router, staff.functions |
| `revokeUnlimited` | POST | requireAssurance(aal2) | yes | 44136 | router, staff.functions |
| `endAllStaffSessions` | POST | requireAssurance(aal2) | yes | 44141 | router, staff.functions |
| `readCustomer` | GET | requireSession | yes | 44147 | router, staff.functions |
| `endCustomerSessions` | POST | requireAssurance(aal2) | yes | 44148 | router, staff.functions |
| `resetCustomerSecondFactor` | POST | requireAssurance(aal2) | yes | 44158 | router, staff.functions |
| `adjustCustomerUsage` | POST | requireAssurance(aal2) | yes | 44166 | router, staff.functions |
| `suspendCustomer` | POST | requireAssurance(aal2) | yes | 44178 | router, staff.functions |
| `deleteCustomerAccount` | POST | requireAssurance(aal2) | yes | 44189 | router, staff.functions |
| `openCase` | POST | requireAssurance(aal2) | yes | 44194 | router, staff.functions |
| `listCustomerConversations` | GET | requireSession | yes | 44205 | router, staff.functions |
| `closeCase` | POST | requireAssurance(aal2) | yes | 44206 | router, staff.functions |
| `listCases` | GET | requireSession | no | 44214 | router, staff.functions |
| `readCaseConversation` | GET | requireSession | yes | 44216 | router, staff.functions |
| `readSystemHealth` | GET | requireSession | no | 44221 | router, staff.functions |
| `listAudit` | GET | requireSession | no | 44222 | router, staff.functions |
| `listLibraryItems` | GET | requireSession | no | 44340 | library.functions, router |
| `addLibraryItem` | POST | requireSession | yes | 44349 | library.functions, router |
| `signLibraryItem` | POST | requireSession | yes | 44374 | library.functions, router |
| `deleteLibraryItem` | POST | requireSession | yes | 44385 | library.functions, router |
| `deleteAllLibraryItems` | POST | requireSession | no | 44387 | library.functions, router |
| `deleteMyAccount` | POST | requireAssurance(aal2) | yes | 46931 | account.functions, router |
| `readAgentRelease` | GET | none | no | 54453 | ocade, release.functions |
| `listAccountSessions` | GET | requireSession | no | 67864 | sessions.functions |
| `revokeAccountSession` | POST | requireAssurance(aal2) | yes | 67888 | sessions.functions |
| `revokeOtherAccountSessions` | POST | requireAssurance(aal2) | no | 67930 | sessions.functions |
