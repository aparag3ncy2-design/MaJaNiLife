# Wedding team access review

This review uses fictional guests and orders. Both new roles are opt-in, with separate staff sign-ins for each person. Neither has a default login. Being on the guest list, owning an event or sharing a room grants no staff access by itself. The existing full administrator and internal teams retain their original access.

| Tool | Delivery | Event owner |
| --- | --- | --- |
| MJ Mart orders | Shared order queue, **Started packing** then **Delivered** | Same |
| In-app order sound | Required to open the desk or map | May turn it on or off |
| Explore | Find a room by number and return to orders | No extra staff map tool |
| Products | View items and availability | Also switch availability and add, rename, reorder or remove categories |
| Guests | See names and assigned rooms | Also assign, move or clear rooms and import missing assignments for existing guests |
| Requests | See nonmedical request type, guest, room, status and times | Same |
| Transfers | See arrival and departure times by name and room | Same |
| Events | No staff Events tab or schedule updates | View schedule and changes |

The event owner is a wedding host. Their staff access excludes property settings, phone numbers, guest profile editing, account management, contact exports, product creation and deletion, event editing and announcement publishing. Both roles omit private request messages, medical requests, driver details and pickup addresses. The ordinary guest itinerary remains public.

## Orders and alerts

Multiple delivery people see the same ticket. The server checks the current stage before applying each tap, so a second person cannot mark an order packed twice. Both roles can finish orders dispatched by the existing MJ Mart team. They cannot assign, cancel, reopen or advance scheduled orders early.

The delivery desk requires an active browser audio session. A restored session may need an **Enable order sound** tap. The event owner's switch controls the in-app chime. Background alerts require a separate, signed-in phone subscription and device permission. Device volume, silent mode and system notification controls still apply.

## Room assignments

In **Guests → Room assignments**, an event owner can select a guest and change only their room. Moving someone out of an assigned room ends their existing guest sessions. A guest with open orders must wait until those orders are completed or cancelled.

In **Guests → Guest list**, map full names and room numbers from the first worksheet of a CSV or Excel file. Review the preview before confirming. For the event owner, only missing assignments for uniquely matched active guests can be imported. Duplicate names, unknown guests and conflicting rooms require review. A stale assignment stops the whole import. Existing contacts and profile details remain untouched.

## Local checks

Run `node --test tests/limited-roles.test.mjs` for in-memory permission, order, room and mock notification checks. With the local app running, run `PREVIEW_URL=http://127.0.0.1:5196/ node tests/limited-role-ui.mjs` for WebKit checks with a mocked service. Set `SHOTS` to a local folder to save screenshots. These checks do not prove real phone notification delivery or audibility.
