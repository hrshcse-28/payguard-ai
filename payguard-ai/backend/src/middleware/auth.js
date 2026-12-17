import { db } from '../lib/db.js';
import { asyncHandler, HttpError } from '../lib/http.js';

/**
 * Validates the Supabase access token sent by the frontend and attaches the merchant.
 * All downstream queries must use req.merchantId (never an id from the request body).
 */
export const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'Authentication required');

  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Invalid or expired session');

  req.user = { id: data.user.id, email: data.user.email };
  req.merchantId = data.user.id;
  next();
});
