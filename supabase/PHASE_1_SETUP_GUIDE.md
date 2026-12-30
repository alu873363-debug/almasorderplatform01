# Phase 1 Setup Guide — Free Supabase Project & Database

Follow these simple steps once to create your free database. Your existing Google Sheets / Apps Script app is **not touched**.

---

## Step 1: Create Your Free Supabase Account & Project
1. Open [supabase.com](https://supabase.com) and click **Start your project** (sign in with GitHub or Google — no credit card required).
2. Click **New project**.
3. Fill in:
   - **Name:** `almas-order-portal`
   - **Database Password:** Create a strong password and save it somewhere safe.
   - **Region:** Pick the region closest to your team (for UAE/Dubai, choose **Mumbai (ap-south-1)** or **Frankfurt (eu-central-1)**).
   - **Pricing Plan:** **Free** ($0/month).
4. Click **Create new project** and wait ~1–2 minutes until it says ready.

---

## Step 2: Run the Database Schema & Security Script
1. In the left menu of Supabase, click **SQL Editor**.
2. Click **New query**.
3. Open `supabase/01_schema_and_rls.sql` from this project, copy the entire file, and paste it into the SQL Editor.
4. Click **Run** (or press `Ctrl + Enter`).
5. Confirm you see **Success. No rows returned.**

*(This creates all tables, indexes, Row Level Security rules, atomic stock-safe order functions, and live Realtime updates.)*

---

## Step 3: Load the 92-Product Sample Catalog
1. In **SQL Editor**, click **New query**.
2. Open `supabase/02_seed_sample_data.sql`, copy the entire file, and paste it in.
3. Click **Run**.
4. Confirm you see **Success**. (You can verify by clicking **Table Editor → products** — you will see all 92 products.)

---

## Step 4: Turn Off Email Confirmation & Create Your Demo Users
Because salespersons sign in with a **picker + PIN** instead of checking email links:
1. Go to **Authentication → Providers → Email**.
2. Turn **Confirm email** **OFF** and click **Save**.
3. *(Optional)* If you want 4-digit PINs instead of 6-digit PINs, set **Minimum password length** to `4` under **Authentication → Sign In / Providers** — otherwise use 6-digit PINs (recommended for stronger security, e.g. `111111`, `222222`, `333333`).
4. Go to **Authentication → Users → Add user → Create new user**. Create these 4 accounts (turn **Auto Confirm User** ON for each):
   - **Admin:** email `admin@almas.app` · password *(choose your strong admin password)*
   - **Salesperson A:** email `sp-01@almas.app` · password `111111`
   - **Salesperson B:** email `sp-02@almas.app` · password `222222`
   - **Salesperson C:** email `sp-03@almas.app` · password `333333`

5. Now link those 4 logins to their roles in **SQL Editor → New query** (run once):

```sql
insert into public.profiles (id, code, name, role, status, email)
select id, 'ADMIN', 'Administrator', 'admin', 'Active', email
from auth.users where email = 'admin@almas.app'
on conflict (id) do update set code = 'ADMIN', role = 'admin', status = 'Active';

insert into public.profiles (id, code, name, role, status, email)
select id, 'SP-01', 'Salesperson A', 'salesperson', 'Active', email
from auth.users where email = 'sp-01@almas.app'
on conflict (id) do update set code = 'SP-01', name = 'Salesperson A', role = 'salesperson', status = 'Active';

insert into public.profiles (id, code, name, role, status, email)
select id, 'SP-02', 'Salesperson B', 'salesperson', 'Active', email
from auth.users where email = 'sp-02@almas.app'
on conflict (id) do update set code = 'SP-02', name = 'Salesperson B', role = 'salesperson', status = 'Active';

insert into public.profiles (id, code, name, role, status, email)
select id, 'SP-03', 'Salesperson C', 'salesperson', 'Active', email
from auth.users where email = 'sp-03@almas.app'
on conflict (id) do update set code = 'SP-03', name = 'Salesperson C', role = 'salesperson', status = 'Active';
```

*(Verify by clicking **Table Editor → profiles** — you should see 4 rows: 1 `admin` and 3 `salesperson` accounts.)*

---

## Step 5: Copy Your 2 Public Keys (Ready for Phase 2)
1. Go to **Project Settings → API** (or **Data API**).
2. Copy these two values somewhere handy:
   - **Project URL** (looks like `https://xxxxxxxx.supabase.co`)
   - **Publishable / anon key** (public key — **do NOT** copy the `service_role` / secret key into the frontend!)

---

## Phase 1 Done Checklist
- [ ] Free Supabase project created
- [ ] `01_schema_and_rls.sql` ran with Success
- [ ] `02_seed_sample_data.sql` ran with Success (92 products visible)
- [ ] 1 Admin + 3 Salesperson accounts created & linked in `profiles`
- [ ] Project URL & anon key ready

Once done, reply **"Approved — start Phase 2"** and I will wire up authentication, live sync, and Supabase calls across the app!
