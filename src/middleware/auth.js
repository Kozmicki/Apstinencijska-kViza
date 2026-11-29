const jwt = require("jsonwebtoken");
const { jwtSecret } = require("../config/env");
const User = require("../models/User");

async function authenticate(req, res, next) {
  const [scheme, token] = (req.get("authorization") || "").split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Potrebna je prijava." });
  }

  try {
    const payload = jwt.verify(token, jwtSecret);
    const user = await User.findById(payload.sub).select("_id username role active");
    if (!user || !user.active) {
      return res.status(401).json({ error: "Korisnicki racun nije aktivan." });
    }
    req.user = user;
    return next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Prijava je neispravna ili je istekla." });
    }
    return next(error);
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      return res.status(403).json({ error: "Nemate ovlasti za ovu radnju." });
    }
    return next();
  };
}

module.exports = { authenticate, requireRole };
