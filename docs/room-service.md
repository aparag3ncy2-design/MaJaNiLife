# Room service and guest access

## Try both sides locally

Run `npm ci`, then `npm run dev -- --host 127.0.0.1 --port 5174 --strictPort` using Node 24. Open [MJ Mart](http://127.0.0.1:5174/#mart) and choose **Sign in**. Enter `9000000204` and choose a test password for the Room 204 demo guest. Use the same password on return visits. In a second tab, open [Home](http://localhost:5174/), choose **Sign in → Use staff code** and enter `ROYAL-DESK`. The two hostnames keep the cookies separate. A separate browser profile also works.

Local sample credentials work only on the loopback API. Fictional assignments, products and orders live in the ignored `.room-service/local.db` SQLite database. Changes survive restarts. Use only fictional data here. The hosted handler has no sample logins, records or automatic staff access. The GPS simulator is a separate development-only tool.

## Guest journey

- Tap **MJ Mart** in the navigation bar or **Open MJ Mart** in Meals. The map and itinerary remain accessible without signing in.
- Open MJ Mart to browse the available items, search, save favourites and build a cart without signing in.
- Choose **Sign in to order** and enter your mobile number and password. Choose a password on your first visit. Each guest in a shared room has their own sign-in. Check your assigned room and items before you tap **Place order**. The menu also has a **Sign in** option.
- The same sign-in works across the guide. Orders and requests initially show only activity from this session. For transfers, Wi-Fi and past activity, tap **Request access** in My Stay → My transfers and show this device to hospitality. A session lasts up to 30 days. Sign out on shared phones.
- Browse **Snacks**, **Drinks**, **Chocolates** and **Essentials** in the left column. Additional categories appear below these when they have available items. Tap a photo for details, the heart to save an item, or **+** to add it. Favourites are stored separately for each sign-in on this browser.
- Tap **Orders** to view your orders. To sign out, open **My Stay** and tap **Sign out** at the top right.
- Find Band-Aid, Crocin, ORS and Powerbank in **Essentials**. For medical assistance, use **My Stay**.
- Tap **View cart** above the tabs to review and adjust quantities. Each order can have up to 2 of each product and 8 items in total, including repeats. The tab remembers product selections. Closing the panel clears your scheduled time and notes.
- **Schedule** offers half-hour slots in Udaipur time over the next 24 hours. The default is as soon as possible. Scheduled times are subject to availability.
- MJ Mart delivers only to your assigned room. If your assignment is incorrect, contact hospitality. A room change signs you out. Sign in again with the same mobile number and password. Notes are for item preferences. The server checks your registration, room, stock and delivery hours.
- **Orders** shows your own requests and their status. A newly placed request can be cancelled until preparation begins. If a connection drops, check Orders or retry without changing the cart. The server recognizes repeat submissions of the same request.
- In **My Stay**, assigned guests see their own name and room, plus other current occupants’ names. Only staff with guest access can see a full roster. First-use passwords do not verify phone ownership.

## Service desk

Guests can sign in with their mobile number before staff add them. Ordering needs a name and room assigned by the team. Read the [first-use risk and password reset steps](sign-in.md#guest-sign-in) before inviting guests. Confirm the recipient on delivery. For a shared room, assign each guest’s number separately. If two names match, confirm distinct full names with the guests and update the records. Revoke the previous guest at checkout.

1. Choose **Sign in → Use staff code** on Home and enter the assigned team credential. The owner credential and shared admin code have access to every tab. See [guest and team setup](sign-in.md). Staff sessions last eight hours.
2. Under **Guests**, open an existing record or select **Add guest**. Enter the guest’s name, room and unique **Registered mobile**. Confirm the location shown for the room. Choose **Save guest**. See [Excel import and guest setup](sign-in.md#set-up-new-and-existing-guests) to load a full guest list. You can register a guest before check-in and assign the room later. **Sign out devices** invalidates current sessions. Use **Revoke access** on departure. Resolve outstanding requests before changing rooms. Check the room before saving. Each assigned guest can immediately see their roommates’ names in My Stay.
3. In **Products**, tap **Add product** or **Edit** beside any item. Enter its name and category. **Description** is the single blue note below the product name. **Clear** removes it when you save. Changing the photo keeps your wording. Choose a [preset photo](shop-photos.md), upload a photo or remove the current one. Tap **Save product** to publish the changes. The availability switch hides an item temporarily. **Delete product** asks for confirmation and keeps existing orders intact. The server rechecks names and availability at checkout.
   Open **Manage categories** to add or remove a category. Tap **Edit** beside a category to rename it or change its display position, then tap **Save category**. To remove one that has products, choose where to move them first. Hidden products stay hidden. At least one category must remain.
4. Under **Orders**, check the guest name, assigned room, requested time and item preferences, then tap **Start packing**, **Send for delivery** and **Mark delivered**. Staff can cancel an active order. Completed and cancelled tickets move to **History**. The desk checks for changes every six seconds and guest screens every ten seconds while visible. Owners and MJ Mart staff see product photos and quantities even on collapsed orders. Tap **View** on a new order alert to open the receipt. Set up each staff phone as described below.
5. Confirm stock, room assignments, reception contact and staffing with the resort. Use a dedicated event database and agree on a deletion date with the organizers. Revoking a guest stops access and removes their listing. The underlying records and historical orders remain until the operator deletes them.

## Order alerts on staff phones

1. On iPhone or iPad with iOS or iPadOS 16.4 or newer, use **Share → Add to Home Screen** in Safari, then open MaJaNiLife from the new icon. On Android use Chrome in a regular tab.
2. Sign in as the owner or MJ Mart staff. In **Orders → Phone alerts**, tap **Enable**, then allow notifications. Check for **Phone alerts on**.
3. Tap **Test** and lock the phone. A test is scheduled for that device in 15 seconds. If it stays quiet, check the phone’s notification sounds, lock screen settings, silent mode and Focus or Do Not Disturb.
4. Leave the account signed in. **Turn off** stops order alerts on this phone. Sign-out and the end of the eight-hour staff session also stop them. Enable alerts again after your next sign-in.

New orders, including scheduled deliveries, trigger a push at checkout. The alert hides guest details. Tap it to open the receipt in Admin. Device settings and network availability affect delivery and sound. With phone alerts off, the visible dashboard still plays the in-app chime. Tap **Enable sound** if prompted, or **Sound on** to mute it.

## Admin sign-in

On [Home](https://majanilife.vercel.app/), tap **Sign in → Use staff code** and enter the admin code. The existing `/#admin` bookmark also opens the shared form. Each browser receives a separate eight-hour session. Signing out of one browser leaves the others signed in. If already signed in as a guest, sign out of **My Stay** before switching accounts. Use a separate browser or private tab to test checkout at the same time.

The shared code gives full owner access, including private guest requests, contact information and room assignments. Keep it separate from guest invitations. Use a strong code and distribute it only to authorized admins. Individual team credentials still work for staff who need fewer permissions.

To replace or disable the shared code, change or remove the production secret named ROOM_SERVICE_ADMIN_PIN and redeploy. The updated deployment rejects previous shared-code sessions. Keep the independent owner secret unchanged for recovery. After five failed staff-code attempts on one IP address, the local build enforces [progressive retry delays](sign-in.md) of 5, 10, 20 and then 30 seconds. Entries in room-number format have a separate limit.

## Production setup

Deploy the project root including the [Vercel Node function](https://vercel.com/docs/functions/runtimes/node-js) at `api/service.mjs`, its `server/` modules and the Vite app. A static copy of `dist/` alone can only serve the guide. Use Node 26 on Vercel with [SQLite serialization](https://nodejs.org/api/sqlite.html) and a private Vercel Blob store in Mumbai, alongside the function. The guest entry is [Room service](https://majanilife.vercel.app/#service) and the staff entry is [Service desk](https://majanilife.vercel.app/#admin).

Configure the three core server variables below and the [team settings](sign-in.md). Keep credentials out of source control and browser code.

| Name | Value |
| --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Provided by the dedicated private Blob store connection |
| `ROOM_SERVICE_DB_KEY` | Independent 32-byte encryption key as 64 hexadecimal characters. Keep a secure backup outside Git |
| `ROOM_SERVICE_ADMIN_SECRET` | Random 24–256 character secret shared only with authorized staff, for example the output of `openssl rand -hex 32` |
| `ROOM_SERVICE_ADMIN_PIN` | Optional server-only shared admin code, 6–256 characters. Choose a value distinct from all team credentials and room numbers. |

Keep all service secrets sensitive and production-only. Isolate preview deployments from the live store. The first sign-in initializes the tables. The first upgrade adds the original ten wedding products and sets menu prices to ₹0. The next upgrade adds ORS and Crocin once, skipping existing names. A third migration adds water, dental kits, personal care items and quick fixes. The next migration updates the original Crocin description and Powerbank name. Subsequent restarts preserve staff edits and availability. Previously placed orders keep their original receipts. A new staff room directory starts empty. Missing configuration returns HTTP 503 for room service, leaving the public guide usable. The API uses same-origin JSON writes, server-side role checks, rate-limited sign-in and expiring HttpOnly cookies. The production cookie requires HTTPS. Conditional polling checks the session before returning an unchanged result. Rotating the admin secret invalidates all active sessions. Check sign-in, a test order and sign-out on the deployed origin before inviting guests.

The server compresses and encrypts each SQLite snapshot with AES-256-GCM before saving it to `room-service/rooms-v1.sqlite.enc`. It checks the latest version on every transaction and uses [conditional writes](https://vercel.com/docs/vercel-blob/using-blob-sdk) to prevent lost updates. Conflicts restart the transaction on the latest version. Each write replaces the entire encrypted snapshot. This design suits a single event with modest traffic. Monitor storage operations and latency, and migrate to a transactional database service well before the 32 MiB uncompressed limit or sustained high write volume. Maintain protected backups of the encrypted snapshot and its key separately. Changing the key requires decrypting and re-encrypting the data first.

## Repeatable verification

Run `npm test` for database, permission, retry, session, order and existing map tests. After `npm run build`, run `node tests/room-service.mjs` with Playwright Chromium and WebKit installed. The script launches its own local server, creates a fresh disposable database and exercises three independent phone-sized browser sessions. It supports the same `CHROMIUM` and `WEBKIT` executable overrides as the map checks.
