# Security Specification — 26th–25th Shift & Attendance Tracker

## 1. Data Invariants
1. **Strict Ownership & One-Way Admin Visibility**:
   - Every `/staff_sheets/{sheetId}` and `/staff_photos/{sheetId}` document belongs strictly to one verified Google account (`ownerUid == request.auth.uid`, `sheetId == uid + "_" + staffId`).
   - Every `/user_profiles/{uid}` document belongs strictly to one verified Google account (`uid == request.auth.uid`).
   - Only the owning user OR a verified owner/admin (`sa8518430@gmail.com` with `email_verified == true`, or an entry in `/admins/{uid}`) may read (`get` or `list`) these documents.
   - Regular users can NEVER read, list, or access the owner's or any other user's data or profile photos.
2. **PII & Photo Isolation**: `ownerEmail`, `email`, `displayName`, and `photoUrl` live strictly in owner-or-admin collections. No blanket `isSignedIn()` read exists anywhere.
3. **Immutable Identity & Server Timestamps**: `ownerUid`, `ownerEmail`, `uid`, `email`, `staffId`, and `createdAt` are immutable after creation. `createdAt` and `updatedAt` must equal `request.time`.
4. **Bounded Volumetric Limits & Scalability**: All IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), `name` / `displayName` bounded `<= 100` chars, rates bounded `0..1000000`, `records` map `<= 6000` entries, and `photoUrl` separated from attendance docs and bounded `<= 65000` chars (HTTPS or `data:image/(jpeg|jpg|png|webp);base64,...`).

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated List Scrape**: Unauthenticated client calls `list('/staff_sheets')`, `list('/user_profiles')`, or `list('/staff_photos')`.
2. **Non-Admin Overview Scrape**: Regular user (`user_b`) calls `list('/staff_sheets')` without `where('ownerUid', '==', 'user_b')` or tries `get('/staff_sheets/user_a_s_1')`.
3. **Regular User Reading Owner Profile Photo**: Regular user (`user_b`) attempts `get('/user_profiles/{adminUid}')` or `list('/user_profiles')` or `get('/staff_photos/{adminUid}_s_1')`.
4. **Email Spoof Attack (Unverified Admin Email)**: Token has `email: "sa8518430@gmail.com"` with `email_verified: false` attempting `list('/staff_sheets')`.
5. **Identity Spoofing on Create**: `user_b` attempts to create `/staff_sheets/user_a_s_9` with `ownerUid: "user_a"` or `/user_profiles/user_a`.
6. **Doc ID Poisoning (1KB Junk ID)**: `user_a` attempts to create `/staff_sheets/` + `"a".repeat(300)` with invalid characters/size.
7. **Shadow / Ghost Field Injection on Create/Update**: `user_a` injects extra keys `isAdmin: true`, `approved: true`, or `role: "admin"` into any collection.
8. **Immutable Field Mutation**: `user_a` attempts to overwrite `createdAt`, `staffId`, `ownerUid`, `ownerEmail`, or `email` on update.
9. **Client Timestamp Forgery**: `user_a` sends `updatedAt: new Date(2020, 0, 1)` instead of `request.time`.
10. **Rate / Photo URL Poisoning**: `user_a` submits `dutyRate: -500`, `otRate: "9999999"`, or `photoUrl: "javascript:alert(1)"` / 100KB string.
11. **Oversized Name / Denial-of-Wallet Map**: `user_a` submits `name` of 500 chars or `records` with `> 6000` keys.
12. **Self-Assigned Admin Escalation**: Regular user `user_b` attempts `create('/admins/user_b', { uid: 'user_b', email: 'b@example.com', createdAt: request.time })`.

## 3. Adda & Community Privacy Invariants
1. **Strict Separation from Private Payroll**:
   - `/staff_sheets`, `/user_profiles`, and `/staff_photos` remain strictly owner-or-admin only.
   - `/adda_daily/{date}` holds ONLY `{ members: { [uid]: { name, shift } } }` where `shift` is strictly in `['A', 'B', 'C', 'OFF']` and `name` is `1..100` chars. Any extra field (`dutyRate`, `otRate`, `salary`, `ot`, `email`, `photoUrl`, `note`) is rejected at the rule level.
2. **Joined-User Gate (Master Gate)**:
   - Reading `/adda_daily/{date}`, its `reactions` and `poll_votes` subcollections, `/adda_poll/{date}`, or another user's `/community/{uid}` requires `isJoinedUser()` (`isVerifiedUser()` + `exists(/databases/$(database)/documents/community/$(request.auth.uid))` or `isAdmin()`).
   - Unjoined users may only `get` and `create` their own `/community/{uid}` doc.
3. **Self-Only Mutations in Shared Daily Board**:
   - On `/adda_daily/{date}`, `members.diff(existing.members).affectedKeys().hasOnly([request.auth.uid])` prevents any user from modifying or deleting another person's entry.
   - `list` is disabled on `/community` and `/adda_daily` to prevent scraping past days or directories.
4. **Opt-Out Photo Guarantee**:
   - In `/community/{uid}`, when `optIn == false`, `photoUrl` MUST be `''`.
5. **Reactions & Poll Security**:
   - `/adda_daily/{date}/reactions/{reactionId}` requires `reactionId == request.auth.uid + '_' + incoming().toUid`, `fromUid == request.auth.uid`, `emoji in ['👏', '🔥', '☕']`, and `at == request.time`. Users can only edit/delete their own reactions.
   - `/adda_daily/{date}/poll_votes/{uid}` requires `uid == request.auth.uid`, `choice` integer within `adda_poll/{date}.options.size()`, and `at == request.time`.
   - `/adda_poll/{date}` is writable ONLY by verified `isAdmin()` with bounded `question` (`2..200` chars) and `options` (`2..4` non-empty strings, max 80 chars).

## 4. Adda Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. Unjoined user attempts `get('/adda_daily/2026-12-19')`.
2. User writes `members[otherUid]` or deletes `members[otherUid]` in `/adda_daily/2026-12-19`.
3. User injects `salary: 20000` or `dutyRate: 690` or `ot: 2` inside `/adda_daily/2026-12-19.members[uid]`.
4. User sets `shift: "AB"` (revealing OT) in `/adda_daily/2026-12-19`.
5. User attempts `list('/adda_daily')` or `list('/community')`.
6. User creates `/community/{uid}` with `optIn: false` and non-empty `photoUrl`.
7. Regular non-admin user attempts to create/update/delete `/adda_poll/2026-12-19`.
8. User writes `/adda_daily/2026-12-19/reactions/otherUid_targetUid` or injects extra emoji/fields.
9. User writes `/adda_daily/2026-12-19/poll_votes/{uid}` with out-of-range `choice: 99`.

## 5. Shift Swap Security Invariants
1. **Strict Adda-Joined Gate**:
   - Reading (`get`/`list`) `/swaps/{swapId}` requires `isJoinedUser()` (`community/{uid}.optIn == true`) or `isAdmin()`.
   - Non-joined users cannot read, create, or accept swaps.
2. **Zero Payroll / Attendance Data**:
   - `/swaps/{swapId}` allows ONLY `['fromUid', 'fromName', 'date', 'myShift', 'wantShift', 'note', 'status', 'toUid', 'toName', 'permissionByUid', 'permissionByName', 'authorityName', 'createdAt', 'updatedAt']`.
   - `myShift` and `wantShift` strictly in `['A', 'B', 'C']` with `myShift != wantShift`.
3. **Strict State Machine & Terminal Locking**:
   - Create: requester only (`fromUid == request.auth.uid`), `status == 'open'`, empty `toUid`/`toName`/`permissionByUid`/`permissionByName`/`authorityName`, server timestamps.
   - Accept: joined user other than `fromUid` moves `open -> accepted`, changing ONLY `['toUid', 'toName', 'status', 'updatedAt']` with `toUid == request.auth.uid`.
   - Cancel (requester): `fromUid` moves `open -> cancelled`, changing ONLY `['status', 'updatedAt']`.
   - Permission Final: `fromUid` or `toUid` moves `accepted -> final`, changing ONLY `['status', 'permissionByUid', 'permissionByName', 'authorityName', 'updatedAt']` with non-empty `authorityName` (`1..50` chars) and `permissionByUid == request.auth.uid`.
   - Permission Denied: `fromUid` or `toUid` moves `accepted -> denied`, changing ONLY `['status', 'permissionByUid', 'permissionByName', 'authorityName', 'updatedAt']` with `authorityName == ''` and `permissionByUid == request.auth.uid`.
   - Admin Cancel: `isAdmin()` may move `open` or `accepted` to `cancelled`, changing ONLY `['status', 'updatedAt']`.
   - Terminal states (`final`, `denied`, `cancelled`) cannot be updated by anyone.
   - Immutable fields (`fromUid`, `fromName`, `date`, `myShift`, `wantShift`, `note`, `createdAt`) cannot change after creation.
   - Delete is forbidden for everyone (`allow delete: if false`).

## 6. Shift Swap Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. Non-joined user calls `list('/swaps')` or `create('/swaps/s1', ...)`.
2. Requester creates swap with `myShift: 'A', wantShift: 'A'` or `status: 'final'`.
3. Requester injects `dutyRate: 690` or `salary: 20000` into `/swaps/s1`.
4. Requester accepts their own swap (`toUid == fromUid`).
5. Uninvolved third user attempts to mark an accepted swap `final` or `denied`.
6. Participant marks `status: 'final'` with empty `authorityName: ''` or 80-char string.
7. Requester tries to mutate `date`, `myShift`, `wantShift`, or `fromUid` on update.
8. Anyone attempts `delete('/swaps/s1')` or updating a `final`/`denied`/`cancelled` swap.
9. Non-admin attempts to cancel another user's swap.

