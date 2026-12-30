# Phase 6 — Publish Free on GitHub & Cloudflare Pages

Everything in the app is already built and ready to go live on **100% free** HTTPS hosting. Follow these simple steps in order.

---

## Step 1 — Push Your Code to GitHub
1. Click the **GitHub** button in chat (or in the top toolbar of AI Studio).
2. Sign in to GitHub (or create a free account at https://github.com).
3. Create a **Private** repository named `almas-order-portal` and push the code.
4. Double-check: `.env.local` is listed in `.gitignore`, so your personal key file will **not** be uploaded to GitHub.

---

## Step 2 — Deploy Free on Cloudflare Pages
1. Go to https://dash.cloudflare.com/sign-up and create a free account (no credit card needed).
2. In the left menu, click **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Choose GitHub and select your `almas-order-portal` repository.
4. Fill in these exact build settings:
   - **Framework preset**: `Vite`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
5. Open **Environment variables (advanced)** and add these **2** variables:
   - `VITE_SUPABASE_URL` → `https://cobgvbvsqytbxtmolreg.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` → *(your `sb_publishable_...` key from Supabase API settings)*
6. Click **Save and Deploy**.
7. Wait about 1–2 minutes. Cloudflare will give you a free HTTPS link like:
   `https://almas-order-portal.pages.dev`

> Note: Never put any `service_role` or secret key in Cloudflare Pages environment variables. Only the public `sb_publishable_...` key belongs here.

---

## Step 3 — Allow Your Live URL in Supabase Auth
1. Open Supabase Authentication URL settings:
   https://supabase.com/dashboard/project/cobgvbvsqytbxtmolreg/auth/url-configuration
2. Set **Site URL** to your new Cloudflare link (e.g., `https://almas-order-portal.pages.dev`).
3. Click **Save**.

---

## Step 4 — Install on Phones (Android & iPhone)
- **Android (Chrome)**: Open your `.pages.dev` link → tap **Install App** (top bar or sign-in screen) → confirm **Install**.
- **iPhone / iPad (Safari)**: Open your `.pages.dev` link → tap **Install App** to see the guided 3-step popup (**Share** → **Add to Home Screen** → **Add**).

---

## Step 5 — Final Test Checklist
1. Sign in as **Admin** on PC (`admin@almas.app`) and confirm you see the 92 products and dashboard charts.
2. Sign in as **Vivek / Sandeep / Siraj** on two phones at the same time.
3. Submit a small test order on a phone and verify:
   - Stock deducts immediately on both phones and on the Admin PC without refreshing.
   - The order appears under **Sales Orders** on Admin and exports cleanly to **Excel (.xlsx)**.
4. Turn on Airplane Mode briefly on a phone and confirm the amber **Offline Mode** banner appears while the cached catalog stays browsable, and order submission pauses until back online.
5. Cancel the test order from **Admin → Sales Orders** so stock is restored to its original count.
