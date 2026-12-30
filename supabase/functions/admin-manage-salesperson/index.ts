// Supabase Edge Function: admin-manage-salesperson
// Safely creates, updates, resets PIN/password, or disables salesperson Auth accounts
// while keeping SUPABASE_SERVICE_ROLE_KEY strictly inside Supabase's managed server runtime.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ success: false, message: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return json({ success: false, message: 'Server environment is missing Supabase keys.' }, 500);
    }

    const authHeader = req.headers.get('Authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      return json({ success: false, message: 'Missing sign-in token.' }, 401);
    }

    // Verify caller identity using their own JWT (never trust client-sent role claims)
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
      error: authErr,
    } = await userClient.auth.getUser();

    if (authErr || !caller) {
      return json({ success: false, message: 'Invalid or expired session.' }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('role, status')
      .eq('id', caller.id)
      .maybeSingle();

    if (!callerProfile || callerProfile.role !== 'admin' || callerProfile.status !== 'Active') {
      return json({ success: false, message: 'Active Administrator access is required.' }, 403);
    }

    const payload = await req.json();
    const action = String(payload?.action || '').trim();

    if (action === 'create') {
      const name = String(payload?.name || '').trim();
      const email = String(payload?.email || '').trim().toLowerCase();
      const pin = String(payload?.pin || '').trim();
      const status = payload?.status === 'Inactive' ? 'Inactive' : 'Active';

      if (!name || !email || !email.includes('@')) {
        return json({ success: false, message: 'Valid salesperson name and email are required.' }, 400);
      }
      if (pin.length < 6) {
        return json({ success: false, message: 'PIN / password must be at least 6 characters.' }, 400);
      }

      const { data: existingProfiles } = await adminClient
        .from('profiles')
        .select('code')
        .eq('role', 'salesperson');

      const maxNum = (existingProfiles || []).reduce((max, row) => {
        const n = Number(String(row.code || '').replace(/\D/g, '')) || 0;
        return Math.max(max, n);
      }, 0);
      const nextCode = `SP-${String(maxNum + 1).padStart(2, '0')}`;

      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password: pin,
        email_confirm: true,
        user_metadata: { name, code: nextCode },
      });

      if (createErr || !created.user) {
        return json({ success: false, message: createErr?.message || 'Could not create account.' }, 400);
      }

      const { error: profErr } = await adminClient.from('profiles').insert({
        id: created.user.id,
        code: nextCode,
        name,
        role: 'salesperson',
        status,
        email,
      });

      if (profErr) {
        await adminClient.auth.admin.deleteUser(created.user.id);
        return json({ success: false, message: profErr.message }, 400);
      }

      return json({ success: true, code: nextCode });
    }

    if (action === 'update') {
      const code = String(payload?.id || '').trim();
      const name = String(payload?.name || '').trim();
      const newPin = String(payload?.pin || '').trim();
      const status = payload?.status === 'Inactive' ? 'Inactive' : 'Active';

      if (!code || !name) {
        return json({ success: false, message: 'Salesperson ID and name are required.' }, 400);
      }
      if (newPin && newPin.length < 6) {
        return json({ success: false, message: 'New PIN / password must be at least 6 characters.' }, 400);
      }

      const { data: target, error: findErr } = await adminClient
        .from('profiles')
        .select('id, role')
        .eq('code', code)
        .maybeSingle();

      if (findErr || !target || target.role !== 'salesperson') {
        return json({ success: false, message: 'Salesperson not found.' }, 404);
      }

      const { error: updErr } = await adminClient
        .from('profiles')
        .update({ name, status })
        .eq('id', target.id);

      if (updErr) {
        return json({ success: false, message: updErr.message }, 400);
      }

      if (newPin) {
        const { error: pwErr } = await adminClient.auth.admin.updateUserById(target.id, {
          password: newPin,
        });
        if (pwErr) {
          return json({ success: false, message: pwErr.message }, 400);
        }
      }

      return json({ success: true });
    }

    if (action === 'disable') {
      const code = String(payload?.id || '').trim();
      if (!code) {
        return json({ success: false, message: 'Salesperson ID is required.' }, 400);
      }
      const { error } = await adminClient
        .from('profiles')
        .update({ status: 'Inactive' })
        .eq('code', code)
        .eq('role', 'salesperson');

      if (error) {
        return json({ success: false, message: error.message }, 400);
      }
      return json({ success: true });
    }

    return json({ success: false, message: 'Unknown action.' }, 400);
  } catch (err) {
    return json(
      { success: false, message: err instanceof Error ? err.message : 'Unexpected server error.' },
      500
    );
  }
});
