# Phase 3 Optional Guide — Add/Reset Salesperson PINs Inside the Admin Dashboard

You can **already** edit salesperson names, disable/enable access, manage products, adjust stock, edit/cancel orders, and export Excel reports inside the dashboard right now.

If you also want to **create brand-new salesperson accounts** or **reset their PIN/password directly from the Admin Dashboard** (instead of using Supabase → Authentication → Users):

1. Open your Supabase project dashboard:  
   **https://supabase.com/dashboard/project/cobgvbvsqytbxtmolreg/functions**
2. Click **Deploy a new function** → **Via Editor**.
3. Set the function name to **`admin-manage-salesperson`**.
4. Open **`supabase/functions/admin-manage-salesperson/index.ts`** here in AI Studio, copy all (`Ctrl + A`, `Ctrl + C`), paste it into the Supabase function editor, and click **Deploy function**.
5. Done! Supabase automatically provides the private server keys safely inside its cloud — **zero keys in your browser or GitHub**.

*(Included free on Supabase Free tier!)*
