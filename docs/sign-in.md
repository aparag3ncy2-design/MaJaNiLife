# Wedding sign-in and staff access

Tap **Sign in** on Home. Staff choose **Use staff code** on the same form. The `/#admin` bookmark opens that form too. Sign out before switching accounts on a shared device.

## Guest sign-in

Enter your **Mobile number**. You can sign in before the team adds you, with no room number or OTP. For India, use ten digits. For other countries include the country code with a leading `+`. Guests who share a room each use their own number.

On the first visit, choose a **Password** of up to 256 characters with at least one non-space character and tap **Sign in**. Use that password on other devices or after signing out. The server stores a salted password hash. The sign-in cookie lasts up to 30 days. Sign out on shared devices.

**My Stay** shows **Room pending** until hospitality assigns a room to that number. The first assignment appears automatically on the next refresh, usually within ten seconds while the guide is open. If your room is already assigned, you’ll see it on sign-in. Signing in from checkout or the room locator returns you to that task.

**First-use risk** — The first person to enter an unused number sets its password and can see the assigned room, guest name and names of the other current occupants. No phone verification takes place. Check the guest’s number and signed-in account before linking rooms, including through Excel. Keep the guest list private and confirm the recipient on delivery. For account recovery, check the guest’s identity in person, open **Guests → Reset password** and have the guest set a new password immediately. Resetting ends their existing sessions.

### Set up new and existing guests

Open **Guests** and search for the mobile number. A new sign-in appears with just a phone number and **Room pending**. Open that record, add the name and room, then choose **Save guest**. **Add guest** and Excel imports also match a pending account by its mobile number. They keep the password and the signed-in session. A revoked number stays blocked until staff restore it.

To assign rooms in bulk or prepare guests in advance, follow these steps.

1. Sign in as the full administrator or hospitality team. Open **Guests → Guest list · CSV or Excel**. Use **Download template** or a file with your own column headings.
2. Use the first sheet, up to 500 guests and 4 MB. Include a full name and unique sign-in phone per person for new guests. Keep numbers as text to preserve country codes and leading zeroes.
3. Select **Choose CSV or Excel file** and open an .xlsx or UTF-8 CSV. The first nonempty row supplies headings. The app preselects only unique, exact matches for **Name**, **Phone Number** and **Room Number**. Check or select each column, then check the **Spreadsheet layout**.
   - **One guest per row** uses each person’s room as entered. Select **No room column** to leave rooms unchanged and new guests unassigned.
   - **Room on first row of each group** uses the preceding room for guests with a blank room cell. A blank row ends the group.
   - **One row per room, guests in columns** expands each mapped guest into a separate record. Choose **Map another guest** for each additional set of columns.
4. Review the proposed records by room. Choose **Edit** to correct a row in the preview. The file stays unchanged. **Confirm import** adds new guests and fills blanks in matching records. A phone matches an existing account. An exact name and room can also link a missing phone. Blank cells never clear assignments. Identical records are skipped. Duplicates, revoked access or conflicting details block the whole import. Resolve conflicts in **Guests** or correct the file.
5. Open **Guests → Room assignments** and find the room. Choose **Add roommate** to select an existing guest or enter a new guest’s full name, including their surname. A name alone appears under **Shared with** in My Stay. Include a mobile number to link their sign-in. Confirm any move from another room. To edit an assignment, select the person’s name, change or clear **Room or suite**, and choose **Save guest**.
6. To add one guest, choose **Add guest**. Check the name, **Registered mobile** and **Room or suite**, then **Save guest**. Verify the map location against the room assignment. **Export guest list** downloads names, phone numbers and rooms. Restrict access to the file and remove unused copies.

**Existing guests only** works without a phone column. It matches a unique full name on file and fills missing rooms only. Unknown names, duplicates and conflicting room changes block the import. This is the only import mode for the event owner. That role can move or unassign individual guests in **Room assignments → Save room**. It has no guest creation, phone editing or list export controls.

To limit bulk account creation on shared Wi-Fi, each network address can create up to 360 new accounts in five minutes. This limit applies only to new accounts. Returning guests can continue signing in with their existing passwords.

## Private information

Only staff with guest access receive the room directory. Once a room is assigned, **My Stay** shows the signed-in guest’s name and room, plus the other active guests’ names in that room. It does not send roommates’ contacts, profiles or bookings. Looking up another room number on the map only shows its location.

Personal transfers, Wi-Fi and previous activity require an in-person identity check. The guest never enters a second code.

1. On the guest’s phone, open **My Stay → My transfers** and tap **Request access**. To locate the assigned room, open **Explore → Room Number**.
2. On the staff dashboard, under **Guests**, open that guest’s record. Check their identity and match the time on their phone to the pending request in India time.
3. Tap **Approve device** and **Confirm approval**. Only that signed-in device receives access. Unconfirmed requests expire after ten minutes.

Use **Sign out devices** to end all sessions. Replacing an existing name, changing an assigned room or changing the mobile number signs the guest out on all devices. A room change keeps the password. Changing the mobile number clears the password for the new number. Resolve open orders before moving a guest. Revoke access at checkout and create a new guest profile for the next occupant. Use **Restore access** to reactivate a revoked profile.

### Delete a guest

Only a full administrator can delete a guest. In **Guests**, search for the name or phone number and open the record. Under **Guest access** or **Access revoked**, select **Delete guest**. Check the name, number and room, then choose **Confirm delete**. Choose **Keep guest** to cancel. Complete or cancel any open orders and requests first.

Deletion permanently removes the profile, password, room assignment and notification subscriptions. It signs the guest out on every device and removes their name from roommates’ **Shared with** lists. Completed and cancelled orders and requests stay on file, including information on past receipts. The phone number can register again with a new account. To keep a number blocked, use **Revoke access**.

### Manage several guests at once

Full administrators can tick up to 500 accounts in **Guests**. Use **Select all** to select the current search results. In **Room assignments**, tick a room to select its occupants or tick individual names. Both views share one selection. Searching again keeps previous selections. **Clear** removes all ticks.

Choose **Reset passwords** or **Delete**, review the names, rooms and numbers, tick the confirmation and confirm the count. **Cancel** keeps your selection. If a record changed or is ineligible, the whole action stops. You can deselect the flagged guests and review the smaller group.

* **Reset passwords** signs active guests with mobile numbers out on every device. Rooms and history stay in place. Verify each guest first and have them sign back in immediately. The first person to enter the number can set its new password without phone verification.
* **Delete** follows the permanent deletion rules above. Resolve open orders and requests first or deselect those guests.

## Local testing

Run `npm run dev` and open the printed localhost URL. Local data lives in `.room-service/local.db`. The default preview provides one fictional guest login for Room 204. Enter `9000000204` and choose a test password. On later visits use that same password. This number is for localhost only. To test a shared room, add a second guest to Room 204 with a different fictional mobile number, then sign in from a separate browser profile.

- In a separate browser profile, choose **Sign in → Use staff code** on Home and enter `ROYAL-DESK` for owner access. Use `ROYAL-PLANNER`, `ROYAL-HOSPITALITY`, `ROYAL-HOTEL`, `ROYAL-MART`, `ROYAL-TRANSPORT` or `ROYAL-MEDICAL` to check individual team permissions.
- Run `node --test tests/service-api.test.mjs tests/blob-orders.test.mjs` for room assignments, storage, delivery, access controls and concurrent requests.

### Free SMS sign-in preview

Run `npm run dev:otp` on Node 24. This starts an isolated, loopback-only server with a temporary guest database and a simulated inbox. It uses the same code generation, expiry, send limits and session logic as the optional live adapter. No provider account, billing, Firebase emulator or phone is required. Use synthetic numbers only.

1. Open [Sign in](http://127.0.0.1:5182/#stay). Choose **Use demo number 90000 00204** for Room 204 or enter `9000000307` for Suite 307.
2. Choose **Send code** and open the [SMS inbox](http://127.0.0.1:5182/sms-inbox). Copy the six digits for your number and return to the original tab. Choose **Verify & sign in**.
3. Check **My Stay** or start from **MJ Mart** to return to your cart after verification. The first successful code activates the invited account. Further sign-ins use a new code. A device stays signed in for up to 72 hours. Private records still need hospitality approval.
4. In a separate browser profile choose **Use staff code**, enter `ROYAL-DESK` and open **Guests**. Check the send allowance or add a guest with a name, assigned room and unique test mobile number.
5. Stop the preview with Ctrl+C to discard its database and messages. The ordinary `npm run dev` server keeps mobile and password sign-in.

Run `node tests/otp-phone.mjs` with a fresh preview and Playwright WebKit and Chromium installed. `npm test` uses simulated requests and local databases, including a three-day test with 2,000 successful activations and a separate test of competing writes to mocked encrypted storage. These checks do not measure carrier latency or peak production load.

### WhatsApp simulation on localhost

Run `npm run dev:whatsapp`. This separate preview uses a mock ₹50 wallet. Each code or resend deducts ₹0.25 from the simulation. No calls go to Fast2SMS, WhatsApp or an SMS fallback. It needs no credentials, DLT registration or real phone numbers.

1. Open [WhatsApp sign-in](http://127.0.0.1:5183/#stay). Tap **Use demo number 90000 00204**, then **Send code**.
2. Tap **Open WhatsApp inbox**. The [local inbox](http://127.0.0.1:5183/whatsapp-inbox) shows your six-digit code and the simulated balance. Copy the code and verify it in the original tab.
3. Use `9000000307` to try a different room or **Use staff code** and `ROYAL-DESK` to check the remaining count in **Guests**.

Only active guests with an assigned room receive a simulated code. A successful verification removes it from the inbox. Verification does not spend additional credit. The preview stops at 200 sends. Restarting the preview resets the wallet, test guests and sessions. For the mobile tests, start with a fresh preview and run `node tests/otp-phone.mjs --whatsapp`.

### SMS adapter reference for isolated tests

The production app always uses mobile number and password. The SMS adapter is disconnected from the production app and the sign-in page. Only the separate localhost previews offer codes. The following settings describe the adapter test configuration.

| Setting | Value |
| --- | --- |
| `VITE_MJ_SMS_LOGIN` | `1` in the isolated adapter test |
| `MJ_SMS_SEND_MODE` | `fast2sms` in the adapter test |
| `MJ_SMS_MAX_SENDS` | Whole number from 1 to 2000, covering the entire event and any paid tests |
| `FAST2SMS_API_KEY` | Private server credential |
| `FAST2SMS_SENDER_ID` | Approved case-sensitive sender header |
| `FAST2SMS_MESSAGE_ID` | Short Fast2SMS message ID for the approved template |

In a code preview, the owner and hospitality desk see the remaining allowance in **Guests**. Every attempted provider send, including a resend or uncertain timeout, uses one slot. The counter persists across redeploys and midnight. The app does not retry uncertain sends automatically. This is a limit on requests, not an invoice or confirmation of delivery. Allow for resends when planning the number of guests.

Codes expire after five minutes, with five guesses per code. A replacement after 30 seconds invalidates the old code. Requests are limited to five per number per hour and 100 per minute per network address. Keep the verification tab open. A different browser cannot redeem its code. Changing the registered mobile number invalidates existing sessions and resets activation. The server stores a keyed code verifier, never the plaintext code in the database.

## Production configuration

Choose staff credentials that cannot be mistaken for room numbers. The shared form rejects staff credentials that match the room format, including purely numeric room numbers up to 32 characters. The server checks the submitted code and never takes a role from the form.

1. Retain the existing private Blob store, `BLOB_READ_WRITE_TOKEN`, `ROOM_SERVICE_DB_KEY` and `ROOM_SERVICE_ADMIN_SECRET`. Changing the database key prevents access to saved records. Keep the owner secret restricted to the wedding lead. Configure the shared admin code separately as a sensitive production variable.
2. Set a separate random server secret for each participating team. Use a distinct 24–256 character value for each, for example one generated with `openssl rand -hex 24`. Leave an unused role unset. Invalid or duplicate credentials prevent the service from starting. Never put credentials in a link, public directory, `VITE_` variable or Git.
3. Under **Guests**, [match room assignments](#set-up-new-and-existing-guests) to each guest’s mobile number when rooms are ready. Confirm staff contact numbers, venue assignments, hours and stock before opening orders.
4. Test using separate browsers for staff and guests. Sign in with a new number, assign the room in **Guests** and check that **My Stay** updates without a second sign-in. Confirm that the guest cannot read earlier requests or receipts until staff approve the device.

| Staff secret | Dashboard access |
| --- | --- |
| `ROOM_SERVICE_ADMIN_PIN` | Full dashboard, including all records and private requests |
| `ROOM_SERVICE_PLANNER_SECRET` | Schedule, venues, menus, wardrobe links and announcements |
| `ROOM_SERVICE_HOSPITALITY_SECRET` | Guest access, rooms, contacts, room corrections, special requests and lost property |
| `ROOM_SERVICE_HOTEL_SECRET` | Housekeeping, towels, luggage and checkout requests |
| `ROOM_SERVICE_MART_SECRET` | Catalogue availability, delivery hours, orders, assignments and delivery status |
| `ROOM_SERVICE_TRANSPORT_SECRET` | Guest names, transfers and transport requests |
| `ROOM_SERVICE_MEDICAL_SECRET` | Medical requests and private replies |

Staff sessions last eight hours. Changing a team credential and redeploying invalidates sessions using that credential. Use duty contacts for urgent help. After five failed staff attempts from one network, the service pauses new staff attempts for 5 seconds. Further failures increase the wait to 10, 20 and then 30 seconds. Five minutes without a failed staff attempt clears the counter. An existing five-minute block still expires at its original time. Shorter waits allow more guesses, so protect staff codes. Guest sign-in limits are unchanged.

See the [access review](wedding-admin-review.md) for the delivery and event owner roles. Use separate individual staff codes only after approval. These roles have no default credentials.

### Optional individual staff codes

Set `ROOM_SERVICE_STAFF_CODES` as a sensitive, server-only JSON object. Each key is a team (`planner`, `hospitality`, `hotel`, `mart`, `transport`, `medical`, `delivery` or `eventOwner`). Its value is a list of individual codes. This example uses placeholders that must be replaced before deployment.

```json
{"mart":["<person A>","<person B>"],"hotel":["<person C>"]}
```

Generate a distinct random 24–256 character code per person, for example with `openssl rand -hex 24`. Keep a private record of who received each code. Each person enters their code under **Sign in → Use staff code**. The dashboard opens with that team’s permissions. The existing shared team codes and owner PIN remain available when configured.

Remove one person’s code and redeploy to revoke that code and its sessions independently. Keep the other codes unchanged. Anyone who knows a shared team code can still use it. Rotate or unset that shared code when moving the team to individual access. Leaving `ROOM_SERVICE_STAFF_CODES` unset preserves the original setup. Invalid JSON, unknown teams, short codes or duplicates prevent startup.
