# NutriScan Firestore Security Specification

## Data Invariants
1. Every document lives under `/users/{userId}` and is strictly readable and writable only by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. PII (`email`, `photoUrl`) is isolated in `/users/{userId}/private/account` and never publicly listable or readable by other users.
3. Sensitive dietary/health guidance is isolated in `/users/{userId}/nutrition/profile` and strictly owner-only.
4. A `ScanAssessment` under `/users/{userId}/foodItems/{itemId}/scans/{scanId}` can only be created if the parent `foodItems/{itemId}` exists and belongs to `userId`, and scans are immutable once created.
5. `CookingSession` records enforce terminal state locking: once `status` becomes `completed` or `cancelled`, no further updates are permitted.
6. All `createdAt` and `updatedAt` timestamps must strictly equal `request.time`, and `createdAt` + `ownerId` / `uid` are immutable after creation.
7. Every document ID passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string enforces explicit `.size()`, and every array enforces bounded `.size()` and element type validation.

## Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `get /users/u1/foodItems/item1` with `auth == null`.
2. **Unverified Email Write**: `create /users/u1` with `auth.uid == 'u1'` and `email_verified == false`.
3. **Cross-User PII Leak**: `get /users/u1/private/account` as `auth.uid == 'u2'`.
4. **Owner Spoofing**: `create /users/u1/foodItems/item1` with `ownerId: 'u2'`.
5. **Shadow Ghost Field**: `create /users/u1/foodItems/item1` containing extra `isAdmin: true`.
6. **ID Poisoning**: `create /users/u1/foodItems/bad$id!...` exceeding regex or 128 chars.
7. **Orphaned Scan Write**: `create /users/u1/foodItems/nonexistent/scans/s1` when parent item does not exist.
8. **Immutable Scan Tampering**: `update /users/u1/foodItems/item1/scans/s1` modifying `confidenceScore`.
9. **Client Timestamp Forgery**: `create /users/u1/foodItems/item1` with backdated `createdAt != request.time`.
10. **Terminal Cooking Session Mutation**: `update /users/u1/cookingSessions/c1` when `existing().status == 'completed'`.
11. **Array Type/Size Poisoning**: `create /users/u1/nutrition/profile` with 30 allergies or non-string first element.
12. **Blanket List Scraping**: `list /users/u1/foodItems` as `auth.uid == 'u2'`.
