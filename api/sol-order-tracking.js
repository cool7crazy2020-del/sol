// SOL admin-only fulfillment and tracking updates.
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STATUSES = new Set(['processing', 'in_production', 'shipped', 'delivered']);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Order tracking is not configured.' });
  }
  const token = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Sign in to SOL Studio.' });
  try {
    const userResponse = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token }
    });
    if (!userResponse.ok) return res.status(401).json({ error: 'Your SOL session expired. Sign in again.' });
    const user = await userResponse.json();
    const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY };
    const adminUrl = new URL(SUPABASE_URL + '/rest/v1/sol_admins');
    adminUrl.searchParams.set('select', 'user_id');
    adminUrl.searchParams.set('user_id', 'eq.' + user.id);
    adminUrl.searchParams.set('limit', '1');
    const adminResponse = await fetch(adminUrl, { headers });
    if (!adminResponse.ok) throw new Error('Could not verify SOL admin access.');
    const admins = await adminResponse.json();
    if (!Array.isArray(admins) || !admins.length) return res.status(403).json({ error: 'Only SOL admins can update tracking.' });

    const body = req.body || {};
    const id = String(body.order_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    const status = String(body.fulfillment_status || 'processing');
    if (!STATUSES.has(status)) return res.status(400).json({ error: 'Choose a valid order status.' });
    const tapstitchOrderNumber = String(body.tapstitch_order_number || '').trim().slice(0, 100);
    const trackingNumber = String(body.tracking_number || '').trim().slice(0, 120);
    const carrier = String(body.tracking_carrier || '').trim().slice(0, 60);
    const trackingUrl = String(body.tracking_url || '').trim();
    if (trackingUrl && (trackingUrl.length > 1200 || !/^https:\/\//i.test(trackingUrl))) {
      return res.status(400).json({ error: 'Tracking link must be a valid HTTPS URL.' });
    }
    const patch = {
      fulfillment_status: status,
      tapstitch_order_number: tapstitchOrderNumber || null,
      tracking_number: trackingNumber || null,
      tracking_carrier: carrier || null,
      tracking_url: trackingUrl || null
    };
    const updateUrl = new URL(SUPABASE_URL + '/rest/v1/sol_orders');
    updateUrl.searchParams.set('id', 'eq.' + id);
    const update = await fetch(updateUrl, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(patch)
    });
    if (!update.ok) {
      console.error('SOL tracking update failed:', update.status, (await update.text()).slice(0, 500));
      return res.status(500).json({ error: 'Could not save tracking. Check that the tracking database update has been applied.' });
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('SOL tracking update error:', error.message);
    return res.status(500).json({ error: 'Tracking update is temporarily unavailable.' });
  }
};
