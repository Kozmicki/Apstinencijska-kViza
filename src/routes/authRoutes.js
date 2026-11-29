const express = require("express");
const rateLimit = require("express-rate-limit");
const { authenticate } = require("../middleware/auth");
const { login, register, currentUser, changePassword } = require("../controllers/authController");
const { connectStatus, connectOnboarding } = require("../controllers/connectController");

const router = express.Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Previse pokusaja prijave. Pokusajte ponovno kasnije." },
});
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Dosegnut je satni limit kreiranja računa. Pokušajte kasnije." },
});

router.post("/login", loginLimiter, login);
router.post("/register", registrationLimiter, register);
router.get("/me", authenticate, currentUser);
router.patch("/me/password", authenticate, changePassword);
router.get("/me/connect", authenticate, connectStatus);
router.post("/me/connect", authenticate, connectOnboarding);

module.exports = router;
