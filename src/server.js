const bcrypt = require("bcryptjs");
const app = require("./app");
const connectDatabase = require("./config/database");
const { port, adminUsername, adminPassword } = require("./config/env");
const User = require("./models/User");
const { startPrizeWorker } = require("./services/prizeSettlement");

async function ensureAdmin() {
  const existingAdmin = await User.findOne({ role: "admin" }).select("_id");
  if (existingAdmin) return;
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  await User.create({ username: adminUsername, passwordHash, role: "admin" });
  console.log(`Pocetni admin "${adminUsername}" je kreiran.`);
}

async function start() {
  await connectDatabase();
  await ensureAdmin();
  app.listen(port, () => {
    console.log(`Apstinencijska kViza radi na http://localhost:${port}`);
    startPrizeWorker();
  });
}

start().catch((error) => {
  console.error("Pokretanje aplikacije nije uspjelo:", error);
  process.exitCode = 1;
});
