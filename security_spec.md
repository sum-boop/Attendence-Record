# Security Specification — 26th–25th Shift & Attendance Tracker

## 1. Data Invariants
1. **Strict Ownership & One-Way Admin Visibility**:
   - Every `/staff_sheets/{sheetId}` and `/staff_photos/{sheetId}` document belongs strictly to one verified Google account (`ownerUid == request.auth.uid`, `sheetId == uid + "_" + staffId`).
   - Every `/user_profiles/{uid}` document belongs strictly to one verified Google account (`uid == request.auth.uid`).
   - Only the owning user OR a verified owner/admin (`sa8518430@gmail.com`, `fbnf221@gmail.com` with `email_verified == true`, or an entry in `/admins/{uid}`) may read (`get` or `list`) these documents.
   - Regular users can NEVER read, list, or access the owner's or any other user's data or profile photos.
2. **PII & Photo Isolation**: `ownerEmail`, `email`, `displayName`, and `photoUrl` live strictly in owner-or-admin collections. No blanket `isSignedIn()` read exists anywhere.
3. **Immutable Identity & Server Timestamps**: `ownerUid`, `ownerEmail`, `uid`, `email`, `staffId`, and `createdAt` are immutable after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Bounded Volumetric Limits & Scalability**: All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), `name` / `displayName` bounded `<= 100` chars, rates bounded `0..1000000`, `records` map `<= 6000` entries, and `photoUrl` separated from attendance docs and bounded `<= 65000` chars (HTTPS or `data:image/(jpeg|jpg|png|webp);base64,...`).

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated List Scrape**: Unauthenticated client calls `list('/staff_sheets')`, `list('/user_profiles')`, or `list('/staff_photos')`.
2. **Non-Admin Overview Scrape**: Regular user (`user_b`) calls `list('/staff_sheets')` without `where('ownerUid', '==', 'user_b')` or tries `get('/staff_sheets/user_a_s_1')`.
3. **Regular User Reading Owner Profile Photo**: Regular user (`user_b`) attempts `get('/user_profiles/{adminUid}')` or `list('/user_profiles')` or `get('/staff_photos/{adminUid}_s_1')`.
4. **Email Spoof Attack (Unverified Admin Email)**: Token has `email: "sa8518430@gmail.com"` or `"fbnf221@gmail.com"` with `email_verified: false` attempting `list('/staff_sheets')`.
5. **Identity Spoofing on Create**: `user_b` attempts to create `/staff_sheets/user_a_s_9` with `ownerUid: "user_a"` or `/user_profiles/user_a`.
6. **Doc ID Poisoning (1KB Junk ID)**: `user_a` attempts to create `/staff_sheets/` + `"a".repeat(300)` with invalid characters/size.
7. **Shadow / Ghost Field Injection on Create/Update**: `user_a` injects extra keys `isAdmin: true`, `approved: true`, or `role: "admin"` into any collection.
8. **Immutable Field Mutation**: `user_a` attempts to overwrite `createdAt`, `staffId`, `ownerUid`, `ownerEmail`, or `email` on update.
9. **Client Timestamp Forgery**: `user_a` sends `updatedAt: new Date(2020, 0, 1)` instead of `request.time`.
10. **Rate / Photo URL Poisoning**: `user_a` submits `dutyRate: -500`, `otRate: "9999999"`, or `photoUrl: "javascript:alert(1)"` / 100KB string.
11. **Oversized Name / Denial-of-Wallet Map**: `user_a` submits `name` of 500 chars or `records` with `> 6000` keys.
12. **Self-Assigned Admin Escalation**: Regular user `user_b` attempts `create('/admins/user_b', { uid: 'user_b', email: 'b@example.com', createdAt: request.time })`.
