const express = require("express");
const { authenticate, requireRole } = require("../middleware/auth");
const controller = require("../controllers/adminController");

const router = express.Router();
router.use(authenticate, requireRole("admin"));
router.get("/questions", controller.listQuestions);
router.get("/questions/export", controller.exportQuestions);
router.post("/questions", controller.createQuestion);
router.patch("/questions/:id", controller.updateQuestion);
router.delete("/questions/:id", controller.deleteQuestion);
router.get("/users", controller.listUsers);
router.post("/users", controller.createUser);
router.patch("/users/:id", controller.updateUser);
router.delete("/users/:id", controller.deleteUser);
router.get("/winners", controller.listWinners);
router.get("/games", controller.listGames);
router.post("/games", controller.createGame);
router.get("/games/:code/winners", controller.getWinners);
router.patch("/games/:id", controller.updateGame);
router.delete("/games/:id", controller.deleteGame);

module.exports = router;
