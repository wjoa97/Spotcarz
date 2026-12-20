# Spotcarz Security Specification

## Data Invariants
1. PII (`email`) is strictly isolated in `/users_private/{userId}` and readable only by its owner.
2. Public profiles in `/users_public/{userId}` expose zero email or contact PII.
3. Spots in `/spots/{spotId}` bind `ownerId == request.auth.uid` on create and keep `id`, `ownerId`, and `createdAt` immutable.
4. Spot media items in `/spots/{spotId}/media/{mediaId}` inherit read authorization from the parent spot document via Master Gate `get()`.
5. Friend requests transition strictly from `pending` to `accepted` or `rejected` by the recipient `toUid` only.
6. Friendships use deterministic sorted IDs `userA_userB` (`userA < userB`) readable and deletable only by the two participants.
7. All document IDs satisfy `^[a-zA-Z0-9_\-]+$` (length 1..128) and all timestamps match `request.time`.

## Red-Team Dirty Dozen Checks
1. Unauthenticated read/write to any collection -> DENIED by global catch-all.
2. Reading another user's `/users_private/{otherUid}` -> DENIED by `isOwner(userId)`.
3. Listing `/users_private` -> DENIED (`allow list: if false`).
4. Creating a spot with spoofed `ownerId` != `request.auth.uid` -> DENIED.
5. Adding a shadow field (e.g. `isAdmin: true`) on spot create/update -> DENIED by `hasOnly(...)`.
6. Unverified email account attempting write -> DENIED by `request.auth.token.email_verified == true`.
7. Updating someone else's spot metadata -> DENIED by `existing().ownerId == request.auth.uid`.
8. Updating a spot's `likesCount` by +999 -> DENIED by `±1` delta check.
9. Injecting a 10KB string into `spotId` or `make` -> DENIED by `isValidId` and `.size()`.
10. Creating a self-friendship (`userA == userB`) or unsorted ID -> DENIED by `data.userA < data.userB`.
11. Accepting your own sent friend request (`fromUid == request.auth.uid`) -> DENIED by `existing().toUid == request.auth.uid`.
12. Deleting another user's spot or comment -> DENIED by ownership checks.
