const express = require("express");
const { authenticate } = require("../middleware/auth");
const controller = require("../controllers/gameController");
const paymentController = require("../controllers/paymentController");

const router = express.Router();
router.get("/mine", authenticate, controller.myGames);
router.get("/available", authenticate, controller.availableGames);
router.get("/:code", controller.getGame);
router.post("/:code/join", authenticate, controller.joinGame);
router.post("/:code/payment", authenticate, paymentController.createCheckoutSession);
router.delete("/:code/join", authenticate, controller.leaveGame);
router.get("/:code/entry", authenticate, controller.entryStatus);
router.get("/:code/play", authenticate, controller.currentQuestion);
router.post("/:code/answer", authenticate, controller.submitAnswer);
router.get("/:code/leaderboard", controller.leaderboard);

module.exports = router;
