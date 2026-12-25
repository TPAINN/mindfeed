const crypto = require('crypto');

module.exports = function adminAuth(req, res, next) {
  const token    = (req.headers.authorization || '').replace('Bearer ', '').trim();
  const expected = process.env.ADMIN_PASSWORD || '';

  if (!token || !expected) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  // Timing-safe comparison of fixed-length digests: works for any length and any
  // alphabet (comparing by character count cut multi-byte passwords short).
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  if (!crypto.timingSafeEqual(digest(token), digest(expected))) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  next();
};
