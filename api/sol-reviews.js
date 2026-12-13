// SOL verified-purchase product reviews. All purchase checks happen server-side.
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function getUser(token) {
  const response = await fetch(SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + token }
  });
  if (!response.ok) return null;
  return response.json();
}
async function getProduct(productId) {
  const url = new URL(SUPABASE_URL + '/rest/v1/sol_products');
  url.searchParams.set('select', 'id,name');
  url.searchParams.set('id', 'eq.' + productId);
  url.searchParams.set('is_published', 'eq.true');
  url.searchParams.set('limit', '1');
  const response = await fetch(url, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY } });
  if (!response.ok) throw new Error('Could not verify the product.');
  const rows = await response.json();
  return rows[0] || null;
}
async function hasPurchased(email, product) {
  const url = new URL(SUPABASE_URL + '/rest/v1/sol_orders');
  url.searchParams.set('select', 'items,payment_status');
  url.searchParams.set('customer_email', 'ilike.' + email.replace(/[\\%_*]/g, ch => '\\' + ch));
  url.searchParams.set('payment_status', 'eq.paid');
  url.searchParams.set('limit', '100');
  const response = await fetch(url, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY } });
  if (!response.ok) throw new Error('Could not verify your purchase.');
  const orders = await response.json();
  const productName = String(product.name || '').trim().toLowerCase();
  return orders.some(order => Array.isArray(order.items) && order.items.some(item =>
    String(item.product_id || '') === String(product.id) ||
    (!item.product_id && String(item.description || '').trim().toLowerCase() === productName)
  ));
}
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !SUPABASE_SERVICE_ROLE_KEY) return res.status(503).json({ error: 'Reviews are not configured.' });
  try {
    const productId = String(req.method === 'GET' ? req.query?.product_id || '' : req.body?.product_id || '').trim().slice(0, 120);
    if (!productId) return res.status(400).json({ error: 'A product is required.' });
    const product = await getProduct(productId);
    if (!product) return res.status(404).json({ error: 'Product not found.' });

    const authHeader = String(req.headers.authorization || '');
    const tokenMatch = authHeader.match(/^Bearer\\s+(.+)$/i);
    let user = null;
    if (tokenMatch) user = await getUser(tokenMatch[1]);
    if (req.method === 'POST' && !user?.id) return res.status(401).json({ error: 'Sign in to leave a review.' });

    if (req.method === 'GET') {
      const listUrl = new URL(SUPABASE_URL + '/rest/v1/sol_product_reviews');
      listUrl.searchParams.set('select', 'id,rating,review,created_at');
      listUrl.searchParams.set('product_id', 'eq.' + productId);
      listUrl.searchParams.set('is_approved', 'eq.true');
      listUrl.searchParams.set('order', 'created_at.desc');
      listUrl.searchParams.set('limit', '50');
      const listResponse = await fetch(listUrl, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY } });
      if (!listResponse.ok) throw new Error('Could not load reviews.');
      const reviews = await listResponse.json();
      if (!user?.id || !user.email) return res.status(200).json({ reviews, signedIn: false, canReview: false, alreadyReviewed: false });
      const purchased = await hasPurchased(String(user.email).trim().toLowerCase(), product);
      const ownUrl = new URL(SUPABASE_URL + '/rest/v1/sol_product_reviews');
      ownUrl.searchParams.set('select', 'id');
      ownUrl.searchParams.set('product_id', 'eq.' + productId);
      ownUrl.searchParams.set('user_id', 'eq.' + user.id);
      ownUrl.searchParams.set('limit', '1');
      const ownResponse = await fetch(ownUrl, { headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY } });
      if (!ownResponse.ok) throw new Error('Could not check your review status.');
      const ownRows = await ownResponse.json();
      return res.status(200).json({ reviews, signedIn: true, canReview: purchased && ownRows.length === 0, alreadyReviewed: ownRows.length > 0 });
    }

    const email = String(user.email || '').trim().toLowerCase();
    if (!email) return res.status(400).json({ error: 'Your account needs an email address to verify the purchase.' });
    if (!await hasPurchased(email, product)) return res.status(403).json({ error: 'Reviews are only available to customers who purchased this product.' });
    const rating = Number(req.body?.rating);
    const review = String(req.body?.review || '').trim();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Choose a rating from 1 to 5 stars.' });
    if (review.length < 5 || review.length > 1200) return res.status(400).json({ error: 'Your review must be between 5 and 1,200 characters.' });
    const saveUrl = new URL(SUPABASE_URL + '/rest/v1/sol_product_reviews');
    const saveResponse = await fetch(saveUrl, {
      method: 'POST',
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ product_id: productId, user_id: user.id, rating, review, is_approved: true })
    });
    if (saveResponse.status === 409) return res.status(409).json({ error: 'You have already reviewed this product.' });
    if (!saveResponse.ok) {
      const details = await saveResponse.text();
      if (details.includes('sol_product_reviews_one_per_customer')) return res.status(409).json({ error: 'You have already reviewed this product.' });
      throw new Error('Could not save your review.');
    }
    const saved = await saveResponse.json();
    return res.status(201).json({ review: saved[0] });
  } catch (error) {
    console.error('SOL product review error:', error.message);
    return res.status(500).json({ error: error.message || 'Could not process your review.' });
  }
};
