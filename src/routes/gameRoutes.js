const express = require("express");
const { authenticate } = require("../middleware/auth");
const controller = require("../controllers/gameController");

const router = express.Router();
router.get("/mine", authenticate, controller.myGames);
router.get("/available", authenticate, controller.availableGames);
router.get("/:code", controller.getGame);
router.post("/:code/join", authenticate, controller.joinGame);
router.delete("/:code/join", authenticate, controller.leaveGame);
router.get("/:code/entry", authenticate, controller.entryStatus);
router.get("/:code/play", authenticate, controller.currentQuestion);
router.post("/:code/answer", authenticate, controller.submitAnswer);
router.get("/:code/leaderboard", controller.leaderboard);

module.exports = router;
