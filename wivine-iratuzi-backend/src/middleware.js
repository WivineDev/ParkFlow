import jwt from 'jsonwebtoken';
import { db } from './db.js';

export async function authenticate(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  let user;
  try {
    user = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid or expired access token.' });
  }
  try {
    const account = await db.get('SELECT active FROM users WHERE id = ?', [user.sub]);
    if (!account || !account.active) {
      return res.status(401).json({ success: false, error: 'Account is inactive or no longer exists.' });
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, error: 'You are not authorized to perform this action.' });
    }
    return next();
  };
}

export function canAccessFacility(user, facilityId) {
  return user.role === 'Owner' || user.facility_id === facilityId;
}

export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
