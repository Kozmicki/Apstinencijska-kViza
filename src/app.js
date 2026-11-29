const path = require("node:path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { corsOrigin } = require("./config/env");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const gameRoutes = require("./routes/gameRoutes");
const paymentController = require("./controllers/paymentController");
const { notFound, errorHandler } = require("./middleware/errors");

const app = express();
const helmetOptions = process.env.NODE_ENV === "production"
  ? undefined
  : {
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: null,
        },
      },
      strictTransportSecurity: false,
    };
app.use(helmet(helmetOptions));
app.use(cors({ origin: corsOrigin }));
app.locals.publicOrigin = corsOrigin.replace(/\/$/, "");
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), paymentController.webhook);
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/games", gameRoutes);
app.use(
  "/vendor/bootstrap",
  express.static(path.join(__dirname, "..", "node_modules", "bootstrap", "dist")),
);
app.use(express.static(path.join(__dirname, "..", "public")));
app.use(notFound);
app.use(errorHandler);

module.exports = app;
