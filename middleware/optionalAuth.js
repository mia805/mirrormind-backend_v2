const jwt = require('jsonwebtoken');
const config = require('config');

module.exports = function optionalAuth(req, res, next) {
  const token = req.header('x-auth-token');

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, config.get('jwtSecret'));
    req.user = decoded.user;
    return next();
  } catch (err) {
    req.user = null;
    return next();
  }
};
