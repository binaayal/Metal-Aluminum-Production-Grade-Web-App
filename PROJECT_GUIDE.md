# Metal & Aluminum Works: Complete Guide to the Business System

This document explains the whole system: what it is for, who can do what, and every screen from **Dashboard Home** to **User Management**, with all of their capabilities and rules. It describes the system as it is built (January 2027). Each section can be read on its own.

---

## Contents

1. What the system is
2. Key ideas and words used in this guide
3. Roles: who can do what
4. Signing in, the header, language and calendar
5. The screens, in menu order
   - 5.1 Dashboard Home
   - 5.2 Production Jobs
   - 5.3 Recipes
   - 5.4 Inventory & Stock
   - 5.5 Customer Orders
   - 5.6 Quotes
   - 5.7 Purchasing
   - 5.8 Trend Analytics
   - 5.9 Money In
   - 5.10 Money Out (My Expenses for staff)
   - 5.11 Approvals
   - 5.12 Saturday settlement
   - 5.13 Payroll
   - 5.14 Bills & Suppliers
   - 5.15 Money Owed
   - 5.16 Finance Reports
   - 5.17 Budgets
   - 5.18 Accounts & Transfers (and account statements)
   - 5.19 User Management
6. How the pieces work together: complete workflows
7. Guarantees: how the system keeps data correct
8. Languages and the Ethiopian calendar in detail
9. Security, sessions, backups and hosting
10. Limits and things the system deliberately does not do
11. Questions and answers

---

## 1. What the system is

Metal & Aluminum Works is a web application for one metal, aluminium and wood (MDF) fabrication workshop in Ethiopia. It runs in a web browser on computers and phones. It covers the whole business:

- **Operations:** production jobs, product recipes (bills of materials), inventory of raw materials and finished goods, customer quotes and orders, purchasing from suppliers, and trend charts.
- **Finance:** cash, bank and mobile-money accounts (for example CBE, Dashen Bank, Telebirr), money in and money out, approvals, expense claims, supplier bills, budgets, what customers and suppliers owe, weekly and monthly reports, payroll and advances for workshop workers, and the **Saturday settlement** between the business partners.

Important characteristics:

- **Two languages:** English and Amharic (አማርኛ). In Amharic, dates are shown in the Ethiopian calendar.
- **Money in Ethiopian birr (ETB, ብር).** Every amount is stored exactly, as whole santim (1 birr = 100 santim), so there are no rounding errors.
- **Manual data entry.** People enter what happens; there are no machines or sensors feeding data in.
- **No live updates.** A screen shows the data as of when it was loaded. The **Refresh Data** button in the header reloads every screen with the latest data.
- **Four roles:** Owner, Finance, Staff and Viewer (section 3). What each person can see and do depends on their role, and the server enforces it on every request.
- **Records that can be trusted:** posted money entries, stock movements, goods received, recipe versions and payroll records are never edited or deleted. Mistakes are corrected with a new, linked record (for example a reversal), so the history is always complete.

---

## 2. Key ideas and words used in this guide

- **Santim:** one hundredth of a birr. Amounts are typed as birr with up to two decimals, for example `1,250.00`.
- **Business date:** the day a money event belongs to (the date on the entry), in Addis Ababa time. Reports use the business date, not the moment it was typed in.
- **Cash basis:** money is counted when it actually moves. Income counts on the day it is received; an expense counts on the day it is paid. A supplier bill is not an expense until it is paid.
- **Posted:** a money entry that counts in balances and reports. Pending, approved-but-not-paid and rejected entries do not move any balance.
- **Pending:** an expense waiting for approval (for example one submitted by staff).
- **Claim:** an expense someone paid with their own money; the business pays them back later.
- **Reversal:** the way a posted entry is corrected. A reversal copies the entry with the amount negated, dated on the original's business date, so that period is corrected. The original stays on record.
- **Revised:** a week or month whose figures changed because entries dated in it were entered after it ended.
- **Transfer:** money moved between two of the business's own accounts. It is neither income nor expense.
- **Week:** always **Sunday to Saturday**, in the whole system. The Saturday settlement closes each week.
- **Stock on hand:** the sum of all stock movements of an item. It is never typed in directly.
- **Reserved / Available:** stock can be held (reserved) for a customer order line or a production job. *Available = on hand − reserved.*
- **Recipe (bill of materials):** the materials needed for one unit of a finished product, with a scrap allowance.
- **Partner:** a person who shares the weekly profit (the brothers who own the business). Marked in User Management.
- **Account holder ("Whose money"):** the partner whose money an account is, for the settlement. Accounts without a holder are **shared**.
- **Version check:** jobs, orders, quotes, purchase orders and recipes have a version. If two people edit the same record, the second save is refused with "Someone else changed this…", and they reload to see the latest.
- **VAT:** 15% by default on quotes, orders and purchase orders; adjustable, and 0 for exempt.

---

## 3. Roles: who can do what

Every user has exactly one role. The **owner** creates users and chooses their role in User Management.

| What | Owner | Finance | Staff | Viewer |
| --- | :---: | :---: | :---: | :---: |
| Manage users | Yes | No | No | No |
| Create and change orders, jobs, customers, quotes, purchase orders, catalog items, recipes | Yes | No | No | No |
| Log production runs and stock movements; receive goods | Yes | No | Yes | No |
| Read the operations screens (dashboard, jobs, recipes, inventory, orders, quotes, purchasing, trends) | Yes | Yes | Yes | Yes |
| See finance data and reports | Yes | Yes | Only their own expense submissions | No |
| Record income, transfers, bill payments, bills; add accounts | Yes | Yes | No | No |
| Record expenses | Yes | Yes | Yes (they wait for approval) | No |
| Approve, reject or reverse entries; pay back claims | Yes | Yes, never their own | No | No |
| Close a week in the Saturday settlement | Yes | Yes | No | No |
| Reopen a settled week | Yes | No | No | No |
| Expense categories and budgets | Yes | No | No | No |
| Approve over-budget spending | Yes, with a written reason | No (theirs goes to the owner) | No | No |
| Decide which partner holds an account; mark partners | Yes | No | No | No |
| Payroll: add workers, give advances, pay | Yes | Yes | No | No |

Notes:

- The menu shows only what the role may use. If someone opens a page they may not use, they see "403 - Forbidden". The server refuses the action anyway, whatever the screen shows.
- The **Finance** section of the menu appears for Owner, Finance and Staff. Staff see only **My Expenses** there.
- The footer of the menu shows the role mode, for example "Owner Mode: You can create, edit, approve and manage users." or "Viewer Mode: Write forms & edit buttons are restricted."
- Role changes and deactivation take effect on the person's very next action.

---

## 4. Signing in, the header, language and calendar

### 4.1 Signing in

- The sign-in page asks for **Email Address** and **Password**, and has a language switcher (English / አማርኛ).
- There is no public registration: accounts are created by an owner. The very first owner is created once by the person setting up the server.
- After 10 failed attempts for one email from one computer within 15 minutes, further attempts are refused for a while ("Too many login attempts").
- Every sign-in attempt (successful or not) is recorded and shown to owners in User Management (section 5.19).

### 4.2 Sessions

- A session ends after **8 hours** regardless of activity, or after **60 minutes without activity**. The message is: "Your session ended (an hour without activity, the 8-hour limit, or a password change). Sign in to carry on where you were." After signing in again, the person returns to the page they were on.
- Changing your password keeps you signed in on this device and signs you out on every other device.
- Deactivating a user ends all their sessions immediately.

### 4.3 The header (top bar)

- **Brand:** "METAL & ALUMINUM WORKS — Facility Operations System v1.0".
- **Refresh Data:** reloads every screen with the latest data (the system does not push updates by itself).
- **Language switcher:** English or አማርኛ. The choice is saved on the account, so it follows the person to any computer or phone.
- **Name and role badge:** for example "👑 Owner (Write)", "💰 Finance", "🔧 Staff", "👁️ Viewer (Read-Only)".
- **Change password** (key icon): current password, new password twice. Rules for every password: at least 12 characters; not a common password; not one character repeated; not only digits; not a simple sequence or a mirrored text; not containing your email name or your name. A few unrelated words work well.
- **Sign out.**
- On phones, a menu button opens and closes the side menu.

### 4.4 Language and calendar (summary; details in section 8)

- Every screen, message, error, printed document, account statement line and CSV report is available in English and Amharic.
- **In Amharic, dates are shown in the Ethiopian calendar** (for example ታኅሣሥ 23፣ 2019). In English they are Gregorian (2027-01-01). The data itself is always stored as Gregorian dates.
- Date fields in Amharic offer day / month (መስከረም … ጳጉሜ) / year in the Ethiopian calendar, with the Gregorian date shown beside them, and a button to switch to a Gregorian date picker.

### 4.5 When something goes wrong

- If one screen fails, only that screen shows "Something went wrong on this screen" with **Try again** and **Go to the dashboard**; typed input elsewhere is kept. The problem is reported to the server log automatically.
- If the app was updated while a page was open, a message offers **Reload**.
- Unexpected server errors show a short **reference** code that leads an administrator to the exact log entry.

---

## 5. The screens, in menu order

The side menu has three sections: **Modules** (operations), **Finance**, and **Administration**.

---

### 5.1 Dashboard Home

**Who:** everyone signed in. The money parts appear only for Owner and Finance.

**Purpose:** one screen that shows what needs attention today and how the business stands.

The page is titled **Operational Overview** and has these parts, from top to bottom:

#### Today panel

A list of things that need doing now. It shows "Nothing waiting…" when everything is clear. Items:

- **Ready to deliver** (Orders): customer orders whose goods are all held and ready, with their due date.
- **Goods to receive** (Purchasing): purchase orders sent to suppliers and not yet fully received, with the expected date; late ones say "late, was due …", and partly delivered ones say "part arrived".
- **Jobs short of materials** (Production): running jobs that don't have all the materials they need, with what is short.
- **Bills due** (Owner and Finance only): how many supplier bills are overdue and due in the next 7 days, and the amounts.
- **Expenses to approve** (Owner and Finance): how many expenses wait for approval and the total.
- **Claims to pay back** (Owner and Finance): approved claims owed to staff and the total.

Each item links to the screen where it is handled.

#### This week's money (Owner and Finance only)

- The current week (Sunday to Saturday) with three figures: **Income**, **Expenses** and **Net profit** (income minus expenses, cash basis).
- **To settle on Saturday so far:** which partner sends which partner how much, as of now (from the Saturday settlement).
- **Balance in each account:** every active account with its holder and current balance, and the total. Each account links to its statement.
- A link to the **Saturday settlement** page.

#### KPI cards

- **In progress jobs:** how many jobs are In Progress, with how many are Pending and On Hold.
- **Low stock alerts:** how many items are at or below their low-stock threshold ("Requires stock reorder" or "All items optimal").
- **Active orders:** open customer orders, with how many are overdue and due within 7 days.
- **Fulfillment rate:** fulfilled orders as a share of all orders that were not cancelled.

These counts cover all records, not just one page.

#### Orders Due Soon & Overdue

Active orders that are overdue or due within 7 days, most urgent first, each with its requested delivery date and an Overdue / Due soon badge. Link: **All Orders**.

#### Low-Stock Material Alerts

The most critical low-stock items (up to 10): name, type (raw material or finished good), current stock, threshold and "Reorder Needed". A link shows all low-stock items in Inventory.

#### Active Production Jobs

Jobs that are not completed or cancelled: target units, produced units and target date. Link: **All Jobs**.

---

### 5.2 Production Jobs

**Who:** everyone can read. The **owner** creates jobs and changes their status. **Owner and staff** log production runs.

**Purpose:** track units of work in the workshop from start to finish, with the materials they use.

#### Job list

- Search by description, customer or finished good.
- Filter by **Created** date range and by **Status**.
- Columns: Job ID, description, progress (units produced of target), status, customer / order, target completion date. Jobs not linked to an order are marked **Speculative Stock** (made for stock, not for a specific customer).
- Pages of 50.

#### Creating a job (owner)

**Create Production Job** asks for:

- **Job description / work package**, for example "Fabricate 200 aluminium brackets".
- **Target quantity** in whole units.
- **Target completion date** (7 days ahead by default).
- **Finished good product** (optional): the inventory item the job produces. Good units made are added to its stock.
- **Link to customer order** (optional); without one, the job is speculative or buffer production.

When the job is created it records the product's **current recipe version**, if there is one, and is always compared against that version.

Jobs are also created from an order's **Make N** button (section 5.5).

#### Job statuses

| Status | Meaning | How it changes |
| --- | --- | --- |
| Pending | Created, not started | **Start Job**, or automatically when the first production run is logged |
| In Progress | Being worked on | **Put On Hold**, **Complete Job** |
| On Hold | Paused | **Resume Job** |
| Completed | Finished | (end) |
| Cancelled | Abandoned | **Cancel Job** (from any status except Completed and Cancelled) |

- Every status change is recorded in the job's **Status History** timeline (from, to, who, when).
- Completing or cancelling a job releases the materials still reserved for it.
- Orders and jobs move separately: completing a job does not change its order's status.

#### Job detail page

- Header: job ID, version, output good, recipe version ("none" if no recipe), customer, target date, completed date.
- **Production Progress:** produced / target units and percentage.
- **Planned against actual** (when the job has a recipe):
  - good units, rejected units and the scrap rate;
  - for each material: per unit (including scrap), the plan for the target, the plan for the good units made, what was actually used, and the difference;
  - differences of more than 10%, or materials used that are not in the recipe, are highlighted. Rejected units count as over-use.
- **Materials held for this job:** for the units still to make (scrap included), what is needed, held and short, with **Reserve materials** (owner). Runs use the held materials first. Short materials can be ordered under Purchasing, then reserved again once they arrive.
- **Cost panel** (owner and finance only): material cost, cost per good unit, cost in rejected units, and each material line's cost with where the price came from (average purchase price or standard cost). Lines with no cost are listed as "not costed", with a warning that the totals are too low. Material cost only (no labour or overheads), at the cost when each run was logged.
- **Work Sessions & Material Consumption Audit Log:** every run with good and rejected units, who logged it and when, and the materials consumed (with the plan beside each).

#### Logging a production run (owner or staff)

**Log Production Run** asks for:

- **Good units made** (whole number, 0 or more): added to the finished good's stock.
- **Rejected units** (whole number): made but scrapped; not added to stock.
- **Materials actually used:** one line per material with the quantity (up to 4 decimals). **Fill from recipe** fills the lines from the recipe for the good units; change any number to what was really used. Each material can be listed once.
- Saving takes the materials out of stock and adds the good units, all in one step: either everything is saved or nothing is.
- The run is refused if a material would go below zero stock, if it would take stock reserved for someone else, or if the job is Completed or Cancelled.
- Good units made on a job linked to an order are held (reserved) for that order automatically.
- Each material line records its cost at that moment; later price changes never rewrite it.

---

### 5.3 Recipes

**Who:** everyone can read; the **owner** creates, edits and retires recipes.

**Purpose:** define what goes into one unit of each finished product, so jobs can plan materials and compare the plan with what was actually used.

- The page lists every finished product with its current recipe version, number of materials, and when it was last changed and by whom. Products must first be added as finished goods in Inventory.
- A recipe lists materials for **one** unit of the product. Each material has a quantity per unit (up to 4 decimals) and a **scrap allowance** (a percentage from 0 to 100 for expected offcuts and waste). The screen shows the quantity including scrap.
- **Saving creates a new version.** Versions never change once saved. Jobs already created keep the version they started with; new jobs use the latest. An optional note says what changed (for example "Thinner sheet from new supplier").
- **Edit (new version)**, **Create recipe**, and **Retire** (new jobs for this product will have no recipe).
- The product page lists **earlier versions**, with when each was saved and replaced and how many jobs use it.
- Rules: at least one material; each material once; a product can't be made from itself; if someone else saved a newer version meanwhile, the save is refused ("reopen to see the latest version").

---

### 5.4 Inventory & Stock

**Who:** everyone can read. The **owner** adds catalog items and sets standard costs. **Owner and staff** record stock movements.

**Purpose:** the catalog of raw materials and finished goods, and an append-only record of every stock movement.

#### Catalog list

- Search by name or unit; filter by type (All, Raw Materials, Finished Goods); **Show Low Stock Only**.
- Columns: item name, category (raw material or finished good), current stock (with "reserved · available" when some is held), low-stock threshold, stock status (**Low Stock Alert** or **Optimal Stock**), and a link to the item's **Movement Log**.
- Low-stock items are sorted most critical first.

#### Adding a catalog item (owner)

- **Item name** (for example "Aluminium Sheet 6061 3mm (4x8ft)", "RHS 40x40", "MDF 18mm", "Edge banding", "Paint", "Electrodes", "Loft bed").
- **Item type:** Raw Material (taken in and used up) or Finished Good (manufactured product).
- **Unit of measure:** any unit, for example sheets, bars, metres, kg, pieces.
- **Low-stock reorder threshold:** when stock is at or below it, a warning shows on the dashboard and in the list. 0 turns alerts off for the item.

#### Stock movements (owner or staff)

**Record Stock Movement** asks for the item, the movement type, the quantity (up to 4 decimals) and audit notes.

| Type | Sign | Used for |
| --- | --- | --- |
| Receipt | + | Stock coming in (outside purchasing) |
| Consumption | − | Material used in the shop |
| Shipment | − | Finished goods sent out |
| Adjustment | + or − (not 0) | Scrap, count corrections |

- Movements are permanent records. Stock is always the sum of the movements; it can never go below zero. A movement that would take stock reserved for someone else is refused.
- Movements are also created automatically by production runs, goods received, and deliveries.

#### Item detail page

- Current stock, **Reserved** and **Available**, and the low-stock threshold, with an alert when stock is at or below it.
- **Record Movement for this Item.**
- **Immutable Stock Movement Audit Trail:** timestamp, who recorded it, action type, quantity change and notes (for example "PO-0003 · GRN-0005 · received …" or "Delivered to …").
- **Reserved stock:** every reservation for this item: for which order or job, quantity held, total reserved, status, since when and by whom. Closed reservations show why ("Used", "Delivered", "Order cancelled", "Job completed", "Job cancelled", or the reason typed when released). The owner can **Release** an active reservation with a reason; the stock becomes available to others.
- **Cost per unit** (owner and finance): the cost used now, the **average purchase price** (from goods received, excluding VAT, with how much was bought) and the **standard cost**. The owner can **Set standard cost**. Costing uses the average purchase price; the standard cost only when nothing has been bought through Purchasing.

---

### 5.5 Customer Orders

**Who:** everyone can read. The **owner** creates and manages orders. **Owner and finance** see payments and margin.

**Purpose:** customer commitments from order to delivery and payment.

#### Order list

- Search by customer or product; filter by date and status.
- Columns: order ID, customer name, number of line items, requested delivery date, status, linked production jobs. Pages of 50.

#### Creating an order (owner)

- **Customer account:** pick one, or **+ Add New Customer** (company or person name and contact email/phone).
- **Requested delivery date** (14 days ahead by default).
- **Where the order came from** (optional): TikTok, Telegram, Facebook, Instagram, Phone call, Walk-in, Referral, Other.
- **Line items:** finished product, quantity (whole units), unit price excluding VAT (optional; can be added later), specification notes (for example "Anodized silver finish").
- **VAT %** (15 by default, 0 if exempt) and **Deposit before production %** (50 by default, 0 waives it).
- Creating an order does **not** reserve stock; that is a separate step.

Orders are also created by accepting a quote (section 5.6).

#### Order statuses

| Status | How it is reached |
| --- | --- |
| Received | When created |
| In Production | **Set In Production**, allowed only once the deposit is paid (or the deposit is 0%) |
| Ready for Delivery | **Set Ready for Delivery** |
| Fulfilled | Only by **Record delivery**; there is no separate "mark fulfilled" |
| Cancelled | **Cancel Order**; releases everything held for the order |

Every change is recorded in the order's **Status History** timeline.

#### Order detail page

- Header: customer, "From quote" link (if any), requested delivery date, **Came from** (the owner can change it here), order date, who created it, and delivery details once delivered ("delivered on … by …, received by …").
- **Manual lifecycle controls** (owner): the status buttons above, shown only when allowed.
- **Order line items & specifications:** product, quantity, unit price, line total, specification. **Edit prices, VAT & deposit** (owner).
- **Pricing summary:** subtotal excluding VAT, VAT, total including VAT, and the deposit required. "Not priced yet" until every line has a price. VAT and deposits round half up to the santim.
- **Payments** (owner and finance): total including VAT, paid, still owed (or in credit), the deposit and what is due, and every payment (date, amount, for deposit or balance, account, note, reversals). **Record payment:** amount, date received, account received into, payment method (cash, bank transfer, mobile money, cheque, other), what the payment is for (automatic: deposit first, then balance), note. A payment creates a Money In entry.
- **Stock & production:** per line, ordered, held for this order, free in stock, not in stock, being made, still to make.
  - **Reserve available stock** (owner) holds what free stock allows.
  - **Make N** (owner) creates a production job for the shortfall, linked to the order. It follows the product's current recipe and reserves its materials where stock allows, listing anything short. By default it makes only what stock and running jobs don't already cover.
  - Good units made on the order's jobs are held for it automatically. The order shows **ready** when every line is held.
- **Record delivery** (owner, for orders In Production or Ready for Delivery): delivered on, delivered by, received by (optional), note. It ships the goods out of stock (using what was held first) and fulfils the order in one step. It is refused if the goods are not in stock. Delivery is allowed before full payment; the balance stays on Money Owed. The dialog warns about what is not in stock and about any balance still owed.
- **Margin** (owner and finance): revenue excluding VAT, material cost of the order's jobs, margin and margin %. Warns if some material lines have no cost. Material cost only.
- **Linked production jobs:** each with status and progress.

---

### 5.6 Quotes

**Who:** everyone can read; the **owner** creates and manages quotes.

**Purpose:** price a job for a customer. When the customer accepts, the quote becomes an order with the same prices.

- **List:** quote number (Q-0001…), customer, status, valid-until date, total including VAT, and the order it became. Filter by status.
- **New quote:** customer (or a new one with name and phone/email), product lines with quantity, unit price excluding VAT and specification (size, finish, colour…), VAT %, deposit %, valid until (14 days by default), notes for the customer (for example "Installation not included. Delivery within Addis Ababa.").
- **Statuses:**
  - **draft:** can be edited;
  - **sent:** fixed; set with **Mark sent**;
  - **accepted**;
  - **rejected:** set with **Close as rejected**;
  - **expired:** an open quote past its valid-until date, which can't be accepted.
- **Customer accepted:** asks for the requested delivery date and creates the order with the same lines, prices, VAT and deposit, all in one step. A quote can become only one order.
- **Print / PDF** shows only the quotation document: number, date, valid until, customer, lines, totals, a note that prices are in birr and exclude VAT, the deposit note and the validity note. In Amharic the dates show in both calendars.

---

### 5.7 Purchasing

**Who:** everyone can read. The **owner** creates, sends, cancels and closes purchase orders. **Owner and staff** receive goods. **Owner and finance** enter bills from orders.

**Purpose:** supplier → purchase order → goods received → bill → payment.

#### List

Filters: Open, Drafts, Received, Closed short, Cancelled. Columns: order (PO-0001…), supplier, status, ordered date, expected date, received value.

#### New purchase order (owner)

- **Supplier:** suppliers are added under Bills & Suppliers.
- **Category and subcategory:** what the purchase is for; its bills and budget count against this.
- **Items:** item, quantity (up to 4 decimals), price per unit excluding VAT, specification (thickness, grade, colour…).
- Order date (not in the future), expected delivery date, VAT %, and notes for the supplier.

#### Statuses and actions

- **draft:** editable.
- **sent:** marked sent. Sent orders not yet billed count as **committed** in the budget.
- **partially received / received:** set automatically as goods arrive.
- **Cancel order:** only while nothing has arrived, with a reason. It removes the order from the budget commitment.
- **Close short:** once something has arrived, with a reason. What hasn't arrived is no longer expected.
- **Print:** a supplier copy of the order with "Please quote PO-… on your delivery note and invoice." In Amharic the dates show in both calendars.

#### Receive goods (owner or staff)

- For each line, enter what actually arrived ("All of it" fills the rest). Also: received on, delivery note number, delivered by, notes.
- Each delivery gets a goods received note (GRN-0001…). Every line adds stock immediately, keeping its unit price (for costing). Receiving more than is still expected is refused, even if two people submit at the same time.
- **Deliveries received** lists every delivery with its items and value.

#### Bills and payments

- The order shows ordered, received, billed, paid and still to pay, and warns if more was billed than received.
- **Bill from order** (owner, finance): enter the supplier's invoice (amount including VAT, invoice number, invoice date, due date). The amount defaults to what was received but not yet billed, and all bills together can't exceed the order's value. This creates an ordinary supplier bill, which is paid from Bills & Suppliers (partially or fully).

---

### 5.8 Trend Analytics

**Who:** everyone.

**Purpose:** charts of how the business changes over time.

- **Time period:** 30 days (grouped by day), 90 days (by week), 1 year (by month), or Custom from/to dates. The grouping can be changed (day, week, month).
- **Production throughput & job completion rate:** units produced, jobs completed and jobs put on hold per period, against average completion time in days. Filter by product.
- **Raw material intake vs production consumption:** stock received against stock consumed, and the net change, to spot recurring low stock. Filter by material.
- **Customer order volume & on-time fulfillment %:** orders and cancellations per period, against the share of fulfilled orders delivered on or before the requested date (using the actual fulfilment time). Filter by customer.
- Chart labels follow the language and calendar.

---

### 5.9 Money In

**Who:** Owner and Finance.

**Purpose:** payments received from customers and other income.

- The list shows every income entry: date, amount, account received into, payment method, customer and order, description, receipts, who recorded it, and its status (reversals are marked).
- **Record money in:** amount, date received, account received into, payment method (cash, bank transfer, mobile money, cheque, other), customer (optional), order (optional; the list shows each order's requested date and status), description, and receipt photos or PDFs.
- A payment against an order counts as **deposit** until the deposit is covered, then **balance**.
- **Reverse** (owner, or finance for someone else's entry): posts a reversal dated on the original date (section 2).
- Income entered with a date in a settled week is refused (section 5.12).

---

### 5.10 Money Out (My Expenses for staff)

**Who:** Owner and Finance see **Money Out** (all expenses). Staff see **My Expenses** (only their own submissions).

**Purpose:** expenses paid by the business, and expenses submitted for approval.

#### Recording an expense

- **Amount**; **Date paid** (or **Date spent** for a claim); **Paid from** account.
- **Category and subcategory** (exactly one of each; set up by the owner under Budgets). Some categories require a description.
- **Paid by (person):** who handed over the money.
- **Paid with their own money (pay them back):** makes it a claim. No account is chosen now; it is chosen when the claim is paid back.
- Supplier (optional), description, and receipt photos or PDFs (up to 5 per entry).

#### What happens next depends on the role

- **Staff:** the expense waits for approval and affects nothing until approved ("Submit for approval").
- **Owner or finance:** the expense is posted immediately. A claim is approved immediately and waits to be paid back.
- **Over budget:** if the expense would take its category over the month's budget, a finance user's expense goes to the owner for approval. The owner must give a written reason ("Post over budget").

#### The list

- Filters: Waiting for approval, To be paid back, Posted, Rejected.
- Each entry shows its status, account, category, who paid, spend date for claims, rejection reason, over-budget reason, who approved or paid it back, and receipts.
- **Add receipt** attaches a receipt to an existing entry (the entry itself is not changed; not allowed on rejected entries).
- **Reverse** is available for posted entries (not for reversals; finance can't reverse their own).

#### Receipts

- Photos (JPEG, PNG, WebP) of any size are shrunk in the browser to a JPEG whose longest side is 1600 pixels, about 10 times smaller and still readable. Small photos and PDFs are uploaded unchanged; a PDF can be at most 5 MB.
- Receipts are stored in the database, included in backups, and shown only to people allowed to see the entry.

---

### 5.11 Approvals

**Who:** Owner and Finance.

**Purpose:** record → approve → pay. Nobody but the owner decides on or pays back their own entry.

Three tabs:

1. **To approve:** expenses waiting for approval, oldest first, with who submitted them, date, how long they have waited, amount, category and budget impact ("Would reach … of …"). Over-budget items are marked and need the owner. Filters: submitted by, category, over budget only. Actions:
   - **Approve:** an ordinary expense is posted; a claim moves to To pay back.
   - **Approve over budget:** owner only, with a written reason that is kept with the expense. The dialog shows the budget, spent, committed, this expense, and the projected total.
   - **Reject:** with a reason that is shown to the submitter.
   - On your own entry it says "Your entry: another approver decides".
2. **To pay back:** approved claims, grouped by person, with the number of claims and the oldest spend date.
   - **Pay back** one claim, or **Pay all** of one person's: choose the account the money is paid from, the payment date and the payment method.
   - The claim then posts on the payment date (cash basis) and keeps its spend date.
   - Finance can't pay back their own claim.
3. **Rejected:** rejected expenses with their reasons.

---

### 5.12 Saturday settlement

**Who:** Owner and Finance. Closing a week: Owner and Finance. Reopening: Owner only.

**Purpose:** the weekly settlement between the partners. For each Sunday–Saturday week it shows what each partner collected and spent, the net profit split equally, and who sends whom how much, so everyone ends the week even. On Saturday the week is closed and archived.

#### Before first use

1. In **User Management**, tick **Partner** for each partner (for example both brothers).
2. In **Accounts & Transfers**, set **Whose money** on each account, for example "Abebe – CBE" held by Abebe and "Kebede – Telebirr" held by Kebede. Leave an account **Shared** if it belongs to the business as a whole (for example a workshop cash box).

#### How the numbers are worked out

- Money belongs to the partner who **holds the account** it went into or out of, whoever typed the entry.
- For each partner: **Collected** (income into their accounts), **Spent** (expenses paid from their accounts), **Left in hand** (collected minus spent).
- **Net profit** for the week = all income minus all expenses (cash basis, all accounts). Each partner's **profit share** is an equal part (split exactly to the santim).
- **To settle:** each partner's amount to send or receive so that the money left in the partners' hands comes out equal. The page shows the fewest transfers needed, for example "Kebede → Abebe ETB 325.00".
- **Shared accounts:** their result counts in the profit but the money stays in those accounts; half of it is each partner's (with two partners).
- **Transfers don't count.** The money sent to settle a week is recorded as a transfer between the partners' accounts, so it is never mistaken for income or expense.
- Payroll payments, bill payments and claims paid back are ordinary expenses, so they count automatically.

Example: Abebe collected 100 and spent 300 (left in hand −200). Kebede collected 500 and spent 50 (left in hand +450). Net profit is 250, so each partner's share is 125. Kebede sends Abebe 325; afterwards each has 125.

#### The page

- Week navigation (previous, next, this week) and a status badge: **Open** or **Settled**.
- The transfers, the net profit and each partner's share in large type.
- A table per partner (collected, spent, left in hand, profit share, sends/receives), the shared accounts row, and totals.
- **By account:** each account with its holder, collected and spent; transfers are excluded.
- **Close the week** button, with a confirmation that lists the transfers and reminds you to record the money sent as a transfer.
- **Settled weeks:** the archive of closed weeks with net profit, money sent, and who closed each week and when; click a week to open it.

#### Closing a week

- Allowed from the week's **Saturday** onwards.
- Refused while any ordinary expense dated in that week is still waiting for approval ("Approve or reject them first"). Unpaid claims don't block, because they count when they are paid.
- Closing saves the week's figures exactly as they are ("Settled by … on …").
- While a week is settled, **no money dated in it can be added, changed or reversed**, including approving, paying back or reversing into it. The database itself enforces this, whatever screen is used. The message says: "The week of … to … is settled… An owner can reopen the week."
- Changing an account's holder later does not change a settled week's saved figures.
- If two people press Close at the same moment, only one succeeds.

#### Reopening a week (owner)

- **Reopen the week** with a reason (kept and shown on the page). The money dated in that week can then be corrected. Close it again afterwards; the figures are recalculated.

---

### 5.13 Payroll

**Who:** Owner and Finance.

**Purpose:** workshop workers, the advances they take before pay day, and their pay with the advances deducted.

#### Workers

- **Add worker:** name, phone (optional), paid every **week** or **month**, and the pay per period. Workers don't sign in to the system. Names must be unique.
- The list shows each worker's pay (for example "ETB 2,000.00 a week"), **advances owed** (given and not yet deducted), and the last period paid.
- Actions: **Give advance**, **Pay**, **History**, **Edit** (name, phone, period, rate), **Deactivate/Reactivate**.

#### Giving an advance

- Amount, date given (not in the future), the account it was paid from, and a note.
- The advance is recorded as an ordinary **expense** under the category "Salaries and wages" from that account. It counts in balances, budgets and the Saturday settlement at once.

#### Paying a worker

- **Period from / to:** defaults to this Sunday–Saturday week for weekly workers, or this calendar month for monthly workers.
- **Pay for the period:** the usual rate by default; change it for days off or overtime.
- **Advances to deduct:** by default all advances owed, up to the pay. It can be lowered, but not raised above what is owed or above the pay.
- **To pay now** = pay minus advances deducted. Only this net amount leaves the chosen account, as a salary expense. Advance plus net always equals the pay.
- If the advances cover the whole pay, no money moves and no account is needed.
- If the salary budget is exceeded, the same over-budget rules as Money Out apply (finance's payment waits for the owner; the owner gives a reason).
- Two payments at the same time can't deduct the same advance twice; a retried submission never creates a duplicate.

#### History and corrections

- **History** shows every advance and pay: date, what (advance, or pay for a period), amounts (pay, less advances, paid), status (from which account, waiting for approval, covered by advances, cancelled, reversed, rejected).
- Payroll history is never edited or deleted.
  - To correct a payment that moved money, **reverse its expense** under Money Out; it then stops counting here, and any advance it deducted is owed again.
  - A rejected advance or pay also stops counting.
  - A pay that moved no money (fully covered by advances) can be **cancelled** with a reason.
- A settled week locks payroll payments dated in it, like any other money.

Stored descriptions: an advance is described as "Advance to {worker}" and a pay as "Pay for {worker}". The period is kept on the payroll record and shown on this page in each reader's calendar.

---

### 5.14 Bills & Suppliers

**Who:** Owner and Finance.

**Purpose:** what the business owes suppliers, what is due, and recurring bills like electricity and rent. A bill records what you owe; it becomes money out only when it is paid, so it is never counted twice.

Four tabs:

1. **Due:** bills **overdue** (as of today) and **due in the next 7 days**, including recurring bills that are due but not yet entered ("Not entered – enter actual amount").
2. **All bills:** filter Unpaid, Paid, Void. Each bill shows supplier, category, reference, period (for recurring bills), amount, paid, left, due date, and void reason.
3. **Suppliers:** add a supplier by name; deactivate or reactivate suppliers.
4. **Recurring:** schedules for regular bills: name (for example "Workshop electricity"), supplier, category and subcategory, **due day** (of the month following the billing month) and the first billing month. **Stop** or **Resume** a schedule. Nothing is posted automatically: each month's bill is listed when due, and someone enters the actual amount.

Actions:

- **Enter supplier bill:** supplier, category and subcategory, amount, reference, bill date, due date (not before the bill date), description. For a recurring bill, the billing period is attached; each period's bill can be entered once.
- **Pay:** amount (partial or full, at most what is left), account, date, who paid, and receipts. Each payment creates exactly one money-out entry.
- **Void bill:** with a reason. Only a bill with no payments can be voided; reverse its payments first.

Bills entered from a purchase order (section 5.7) appear here too.

---

### 5.15 Money Owed

**Who:** Owner and Finance.

**Purpose:** who owes what.

- **Customers owe you:** per customer and order: the price including VAT, what has been paid, and what is outstanding, with the order's status and due date. A negative balance shows as credit to the customer. Orders without a price are not included; set prices on orders to track what customers owe.
- **You owe suppliers:** unpaid bills per supplier, with overdue amounts marked.

---

### 5.16 Finance Reports

**Who:** Owner and Finance. Every report can be downloaded as CSV (Excel opens it correctly, including Amharic).

Three tabs:

#### Weekly

A report for one Sunday–Saturday week (Addis Ababa time), with previous/next week navigation. A **Revised** badge shows if entries dated in the week were entered after it ended. Sections:

- **Accounts:** opening, opened this week, money in, money out, transfers in, transfers out, closing, with a check that the numbers add up.
- **Transfers between accounts:** shown separately, because a transfer is neither money in nor money out.
- **Spending by category**, this week against the previous week, with the change.
- **Budgets, month to date**, and **over-budget items with their reasons**.
- **Bills overdue and due in the next 7 days.**
- **Customer balances outstanding** (as of now).
- **Expenses pending approval.**
- **Approved claims to pay back.**
- **Approved expenses with no receipt.**
- **Revisions:** entries dated this week but entered after it ended, and entries entered this week but dated in an earlier week (those weeks are revised).

#### Monthly

- **Monthly profit (cash basis)** for a year: money in, money out and profit per month (money received minus money paid; transfers excluded), months changed after they ended marked as revised, and the year total.
- For a selected month: **spending by category** (with subcategories) and **cash balances** per account.

#### Margin per order

- Orders placed in a chosen date range (cancelled orders excluded): order date, customer, status, revenue excluding VAT, material cost, margin, margin %, number of jobs, and notes (single price, not priced, partly costed, no jobs yet).
- Totals cover priced orders. Material cost only (no labour or overheads).
- One report covers at most 10,000 orders; a longer period is refused with a request to choose a shorter one, rather than showing totals over part of the orders.

In CSV files, dates stay as `YYYY-MM-DD` and amounts as `1234.56`, so spreadsheets can sort and calculate with them.

---

### 5.17 Budgets

**Who:** Owner manages; Finance reads.

**Purpose:** monthly budgets per expense category, and the expense categories themselves.

- Choose a **month** (accounting months are Gregorian calendar months).
- For each category: **Budget**, **Spent** (approved and paid), **Committed** (approved bills not yet paid, approved claims not yet paid back, and sent purchase orders not yet billed), **Remaining** and **Used %**. A warning shows at 80%, and over-budget categories are marked.
- The owner sets or changes a category's budget for the month ("No budget" when none is set; budgets can't be negative).
- **Expense categories:** the owner adds a category with its subcategories (comma-separated) and can **require a description** on every expense in it. Categories and subcategories are never deleted once used; click one to deactivate it (hidden from new expenses) or reactivate it. New subcategories can be added to a category.
- Over-budget spending needs the owner's approval with a written reason (see Money Out and Approvals).

---

### 5.18 Accounts & Transfers (and account statements)

**Who:** Owner and Finance. Deciding whose money an account is: Owner only.

**Purpose:** cash, bank and mobile-money accounts with their balances, and transfers between them.

#### Accounts

- **Add account:** name (for example "Main cash box", "CBE current account", "Telebirr"), type (cash, bank, mobile money), opening date and opening balance (the balance on the opening date; it can't be changed later; corrections are separate entries), and **Whose money** (owner only: a partner, or Shared).
- The list shows each account's type, **whose money**, opening balance and date, and current **balance**, computed from every posted entry. The total covers active accounts. The owner can change whose money an account is directly in the list.
- **Deactivate/Reactivate** an account (a deactivated account can't be used for new entries).
- Entries dated before an account's opening date are refused.

#### Transfers

- **Transfer between accounts:** from, to (two different accounts), amount, date and description. A transfer moves money between the business's own accounts and is neither income nor expense. This is how a partner's settlement payment to the other partner is recorded.
- The transfers list can be reversed like other entries.

#### Account statement (the **Statement** link on each account)

- Quick ranges: **This month**, **Last month**, **This year** (in Amharic these follow Ethiopian months and the Ethiopian year), or custom from/to dates (at most 400 days).
- Shows the **opening balance**, every posted movement in date order with a **running balance** (type, details such as "Transfer out to …", "Money in · No customer", "Money out · category · supplier · paid by …", note, money in, money out, recorded by), and the **closing balance**.
- The closing balance is checked against the balance computed independently. If they ever disagree, the statement says so and should not be relied on.
- **Download CSV** and **Print / PDF**.

---

### 5.19 User Management

**Who:** Owner only.

**Purpose:** create accounts and choose what each person can do.

- **Provision user account:** full name, email, initial password (the password rules from section 4.3 apply) and role:
  - **Owner:** everything, including users, orders, jobs and finance.
  - **Finance:** money in and out, transfers, approvals (not their own).
  - **Staff:** log production runs and stock; submit expenses for approval.
  - **Viewer:** read-only operations screens.
- **User list:** full name, email, role (changeable from a dropdown), account status (Active or Deactivated), **Partner** checkbox, last sign-in, and actions.
  - **Change role:** applies on the person's next request.
  - **Deactivate / Reactivate:** deactivation signs the person out everywhere at once.
  - **Reset password:** sets a new password for someone who forgot theirs. They are signed out on every device and must use the new password; tell them to change it.
  - **Partner:** ticked for the people who share the weekly profit in the Saturday settlement. A partner who still holds accounts can't be unmarked until those accounts are given to another partner or made shared.
- Owners can't deactivate themselves, change their own role or reset their own password here (they use **Change password** in the header). So there is always at least one active owner.
- **Recent sign-ins:** when, which account, the result (signed in, wrong password, unknown email, deactivated account) and from where (IP address).

---

## 6. How the pieces work together: complete workflows

### 6.1 Quote to cash (selling)

1. **Quotes:** create a quote with prices, VAT, deposit and validity; print it or save it as PDF for the customer; **Mark sent**.
2. The customer accepts: **Customer accepted** creates the order with the same lines and prices.
3. **Customer Orders → Payments:** record the deposit (Money In is created).
4. **Stock & production:** reserve available stock; **Make N** creates a job for what's missing and reserves its materials.
5. **Set In Production** (allowed once the deposit is paid).
6. **Production Jobs:** staff log runs; materials leave stock, good units enter stock and are held for the order. When every line is held, the order is **ready**.
7. **Record delivery:** goods leave stock and the order is fulfilled.
8. Record the balance payment. Until then it shows on **Money Owed**.
9. **Finance Reports → Margin per order** shows revenue against material cost.

### 6.2 Procure to pay (buying)

1. **Bills & Suppliers → Suppliers:** add the supplier.
2. **Purchasing:** create the purchase order (category for the budget), then mark it sent. It counts as committed in the budget.
3. **Receive goods** when they arrive; stock increases and purchase prices feed material costing.
4. **Bill from order:** enter the supplier's invoice.
5. **Bills & Suppliers → Pay:** pay the bill (fully or partly); a money-out entry is created and the budget moves from committed to spent.

### 6.3 Expense claim (someone paid from their own pocket)

1. **Money Out / My Expenses:** record the expense with "Paid with their own money".
2. **Approvals → To approve:** approve it (or reject with a reason).
3. **Approvals → To pay back:** pay back one claim or all of a person's claims from an account. It posts on the payment date.

### 6.4 The weekly Saturday routine (partners)

1. During the week, each partner records money in and out against the accounts they hold.
2. On Saturday, check **Approvals** so nothing dated this week is waiting.
3. Open **Saturday settlement**: check the figures and the transfers shown.
4. **Close the week.**
5. Send the money shown (for example Kebede → Abebe) and record it in **Accounts & Transfers → Transfer** between the two partners' accounts. Being a transfer, it does not affect profit.
6. The new week starts from zero; the closed week is in **Settled weeks**.

### 6.5 Payroll routine

1. **Payroll → Add worker** once per worker.
2. When a worker asks for money before pay day: **Give advance**.
3. On pay day: **Pay**. The advances owed are deducted and only the net leaves the account.
4. Everything appears in Money Out (Salaries and wages), in the budget and in the Saturday settlement.

### 6.6 Correcting a mistake

- **A posted money entry:** **Reverse** it (Money In, Money Out or Accounts). The reversal is dated on the original date, so that period is corrected and marked revised. Then enter the correct entry.
- **An entry in a settled week:** the owner reopens the week first, the entry is corrected, then the week is closed again.
- **A stock quantity:** record an **Adjustment** movement with a note.
- **A production run with wrong figures:** record adjustment movements for the differences (runs themselves are permanent).
- **A bill entered wrongly:** void it if it has no payments; otherwise reverse the payments first.

---

## 7. Guarantees: how the system keeps data correct

- **Nothing is silently changed.** Posted money entries, voided bills, receipts, goods received notes, recipe versions, closed reservations, stock movements and payroll records can't be changed or deleted. The database itself refuses it. Corrections are new linked records.
- **Stock can't go negative,** and stock reserved for one order or job can't be taken by another, even when several people act at the same moment (row locks).
- **All-or-nothing steps.** A production run, receiving goods, accepting a quote, recording a delivery, paying a bill, paying a worker and closing a week each either complete fully or not at all.
- **Safe to retry.** If a form is submitted twice (double click, dropped connection), the second submission returns the first record instead of creating a duplicate.
- **Version checks** stop one person's save from silently overwriting another's.
- **Balances are computed, never stored,** from the opening balance and every posted entry. Account statements check their own arithmetic.
- **Settled weeks are locked** by the database.
- **Audit trails:**
  - every job and order status change (who and when);
  - every stock movement (who, when, why);
  - every money entry (who recorded, approved, rejected, paid back or reversed it);
  - every goods receipt, recipe version, settlement close and reopen (with reasons), payroll record and sign-in attempt.
- **Server-side permissions** on every request; the menu only hides what a role can't use.
- **Money is exact:** whole santim, with VAT and deposits rounded half up to the santim, and profit shares split so the parts add up exactly.

---

## 8. Languages and the Ethiopian calendar in detail

### 8.1 Language

- English and Amharic for every screen, message, validation error, printed quote and purchase order, account statement line and CSV report.
- The language is saved on each user's account and follows them to any device. It can be changed on the sign-in page or in the header. Switching reloads the data so server-written text comes back in the new language.
- Names typed by people (customers, items, categories, suppliers) are shown as typed.
- Text the system writes when it creates a record (for example a job description made from an order, a stock movement note, a bill payment description) is written in the language of the person who created it, like typed text. Fixed system reasons, such as why a reservation was closed, are translated on screen for every reader.

### 8.2 Ethiopian calendar

- In Amharic, all dates are shown in the Ethiopian calendar: 12 months of 30 days (መስከረም, ጥቅምት, ኅዳር, ታኅሣሥ, ጥር, የካቲት, መጋቢት, ሚያዝያ, ግንቦት, ሰኔ, ሐምሌ, ነሐሴ) and Pagume (ጳጉሜ) with 5 days, or 6 in a leap year. The year starts on Meskerem 1 (11 September, or 12 September before a Gregorian leap year).
- Dates are always stored as Gregorian dates; only what people see and type changes. So English and Amharic users always agree on the same day.
- **Date fields** in Amharic: day, month and year in the Ethiopian calendar, with the Gregorian date beside them. Pagume is limited to 5 or 6 days. Earliest and latest allowed dates are explained in the calendar shown. A half-entered date blocks the form. The ⇄ እ.ኤ.አ button switches to a Gregorian date picker (useful when copying from a bank statement), and the choice is remembered on that device.
- **Printed quotes and purchase orders** in Amharic show both calendars, for example "ታኅሣሥ 23፣ 2019 ዓ.ም (2027-01-01)".
- **Accounting periods stay Gregorian:** monthly reports, budgets and recurring bills use Gregorian months; in Amharic a month is shown with its Gregorian name, marked እ.ኤ.አ (for example ጃንዩዌሪ 2027 እ.ኤ.አ). The week is Sunday to Saturday in both languages.
- An account statement's "this month", "last month" and "this year" follow Ethiopian months and the Ethiopian year in Amharic.
- Times use the international 24-hour clock in both languages.
- CSV files keep Gregorian `YYYY-MM-DD` dates. Server messages that mention a date use the Ethiopian calendar in Amharic.

---

## 9. Security, sessions, backups and hosting

- Sign-in uses secure, HttpOnly session cookies; sessions are stored in the database, so people stay signed in across server restarts and deploys.
- Sessions end after 8 hours, or 60 minutes without activity, or when the password is changed elsewhere, or when the account is deactivated.
- Passwords are stored hashed (bcrypt), never in plain text, and must pass the password rules.
- Sign-in attempts are rate limited (10 per 15 minutes per computer and email) and recorded.
- Requests that change data must come from the application's own website.
- Strict security headers (HTTPS only, content security policy).
- Logs never contain passwords, cookies or authorisation headers.
- **Hosting:** Render (a managed cloud platform) runs one web service that serves both the application and its API, plus a managed PostgreSQL 16 database. The app is reached at the business's own domain (bought from Yegara, an Ethiopian provider), with HTTPS provided and renewed automatically by Render; the default `onrender.com` address can be switched off. It starts with one small instance and the smallest paid database (about US$14 a month in total at January 2027 prices); two or more instances are recommended for the 99.9% availability target. Database changes are applied automatically on each deploy.
- **Backups:** Render's own database backups, plus a daily independent backup script (including receipt photos) with a checksum and 90-day retention, and a restore check that proves backups can be restored.
- **Storage:** an ordinary record takes about 0.5–1 KB, so a busy day adds under 1 MB (about 100–250 MB a year). Receipt photos, shrunk to about 200–400 KB each, add about 2 GB a year at 20 photos a day. The database is set to 5 GB to start (about two years at that rate) and can be enlarged later without downtime.
- **Quality checks:** every change is tested automatically (hundreds of backend and frontend tests, including a check of every API route against every role) and checked in a real browser before release.

---

## 10. Limits and things the system deliberately does not do

- **No live updates:** use **Refresh Data** to see others' changes.
- **Manual entry only:** no connection to machines, banks or Telebirr; payments are recorded by people.
- **Costing is material cost only:** labour and overheads are not included in job cost or margin.
- **Cash basis:** profit counts money when it moves; supplier bills count when paid.
- **Accounting periods are Gregorian** (months), and the week is Sunday to Saturday, even in Amharic.
- **One settlement rule:** the weekly profit is split equally between all partners.
- **Workers in Payroll don't sign in.**
- **Margin per order** covers at most 10,000 orders per report.
- **Receipt PDFs** are limited to 5 MB (photos of any size are shrunk automatically).
- The Amharic wording has not yet been reviewed by a native speaker.

---

## 11. Questions and answers

**Who can see money?** Owner and Finance see everything financial. Staff see only their own expense submissions. Viewers see no finance data.

**Can a finance user approve their own expense?** No. Only the owner decides on or pays back their own entries; finance users can't approve, reject, reverse or pay back their own.

**What happens when staff submit an expense?** It waits in Approvals and affects no balance or report until an owner or finance user approves it.

**How do I correct a wrong payment?** Reverse it (Money In, Money Out or Accounts). The reversal is dated on the original date, and the original stays on record. If the week is settled, the owner reopens it first.

**Why can't I enter an expense for last Wednesday?** Probably that week has been settled (closed on Saturday). The message names the week. An owner can reopen it with a reason.

**How does the Saturday settlement know whose money is whose?** From the account's holder ("Whose money" in Accounts & Transfers), not from who typed the entry. Accounts without a holder are shared.

**Does the money one partner sends the other count as income?** No. Record it as a transfer between the two partners' accounts; transfers are never income or expense.

**What does "committed" mean in Budgets?** Money promised but not yet paid: approved unpaid bills, approved claims not yet paid back, and sent purchase orders not yet billed.

**Why does stock show "reserved" and "available"?** Reserved stock is held for a specific order or job. Available is what anyone else can still use: on hand minus reserved.

**Can I delete a stock movement?** No. Record an adjustment with a note instead; the history stays complete.

**Why can't I set an order In Production?** The deposit has not been received yet. Record the deposit payment first, or set the deposit to 0%.

**Why was a delivery refused?** The goods are not in stock. Log the production run or correct the stock first.

**How are advances handled in payroll?** An advance is an expense when it is given. The next pay deducts it, so only the net leaves the account; advance plus net equals the pay.

**Can an English-speaking partner and an Amharic-speaking partner use the system together?** Yes. Each sees screens in their own language and dates in their own calendar, and both see exactly the same data.

**Where do I see what customers owe?** Money Owed → Customers owe you, and each order's Payments panel.

**Can the reports be opened in Excel?** Yes. Every finance report, the margin report and account statements download as CSV, and Excel opens them correctly, including Amharic.
