const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const { jwtSecret, jwtExpiresIn } = require("../config/env");

async function login(req, res) {
  const body = req.body || {};
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!username || !password) {
    return res.status(400).json({ error: "Unesite korisnicko ime i lozinku." });
  }

  const user = await User.findOne({ username }).select("+passwordHash");
  if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: "Pogresno korisnicko ime ili lozinka." });
  }

  const token = jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: jwtExpiresIn });
  return res.json({
    token,
    user: { id: user.id, username: user.username, role: user.role },
  });
}

async function register(req, res) {
  const body = req.body || {};
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (username.length < 3 || username.length > 40 || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: "Korisničko ime mora imati 3-40 znakova, a lozinka 8-128 znakova." });
  }

  const user = await User.create({
    username,
    passwordHash: await bcrypt.hash(password, 12),
    role: "player",
  });
  const token = jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: jwtExpiresIn });
  return res.status(201).json({
    token,
    user: { id: user.id, username: user.username, role: user.role },
  });
}

function currentUser(req, res) {
  return res.json({
    user: { id: req.user.id, username: req.user.username, role: req.user.role },
  });
}

async function changePassword(req, res) {
  const body = req.body || {};
  const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ error: "Nova lozinka mora imati 8-128 znakova." });
  }

  const user = await User.findById(req.user.id).select("+passwordHash");
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: "Trenutačna lozinka nije točna." });
  }
  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  return res.json({ updated: true });
}

module.exports = { login, register, currentUser, changePassword };
