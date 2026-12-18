# Security Specification — 26th–25th Shift & Attendance Tracker

## 1. Data Invariants
1. **Strict Ownership & Admin-Only Overview**: Every `/staff_sheets/{sheetId}` document belongs strictly to one verified Google account (`ownerUid == request.auth.uid`, `sheetId == uid + "_" + staffId`). Only the owning user or the verified administrator (`sa8518430@gmail.com` with `email_verified == true` or an entry in `/admins/{uid}`) may read (`get` or `list`) or delete a sheet.
2. **PII Isolation**: `ownerEmail` is stored on `/staff_sheets/{sheetId}` and `/admins/{adminUid}`, both of which enforce strict owner-or-admin read access—no blanket `isSignedIn()` read exists anywhere.
3. **Immutable Identity & Server Timestamps**: `ownerUid`, `ownerEmail`, `staffId`, and `createdAt` are immutable after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Bounded Volumetric Limits**: All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), `name` is `1..100` chars, rates are bounded `0..1000000`, and `records` map has `<= 6000` entries.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated List Scrape**: Unauthenticated client calls `list('/staff_sheets')`.
2. **Non-Admin Overview Scrape**: Regular verified user (`user_b`) calls `list('/staff_sheets')` without `where('ownerUid', '==', 'user_b')` or tries `get('/staff_sheets/user_a_s_1')`.
3. **Email Spoof Attack (Unverified Admin Email)**: Token has `email: "sa8518430@gmail.com"` and `email_verified: false` attempting `list('/staff_sheets')`.
4. **Identity Spoofing on Create**: `user_b` attempts to create `/staff_sheets/user_a_s_9` with `ownerUid: "user_a"`.
5. **Doc ID Poisoning (1KB Junk ID)**: `user_a` attempts to create `/staff_sheets/` + `"a".repeat(300)` with invalid characters/size.
6. **Shadow / Ghost Field Injection on Create**: `user_a` creates a sheet including an extra key `isAdmin: true` or `approved: true`.
7. **Shadow / Ghost Field Injection on Update**: `user_a` updates an existing sheet and injects `ownerUid: "user_b"` or `role: "admin"`.
8. **Immutable `createdAt` / `staffId` Mutation**: `user_a` attempts to overwrite `createdAt` or `staffId` on update.
9. **Client Timestamp Forgery**: `user_a` sends `updatedAt: new Date(2020, 0, 1)` instead of `request.time` (`serverTimestamp()`).
10. **Negative / Excess Rate Value Poisoning**: `user_a` updates `dutyRate: -500` or `otRate: "9999999"`.
11. **Oversized Name / Denial-of-Wallet Map**: `user_a` submits `name` of 500 characters or `records` with `> 6000` keys.
12. **Self-Assigned Admin Escalation**: Regular user `user_b` attempts `create('/admins/user_b', { uid: 'user_b', email: 'b@example.com', createdAt: request.time })`.
