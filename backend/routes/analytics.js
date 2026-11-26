const { Router } = require("express");
const Task = require("../models/Task");
const requireFlag = require("../middleware/requireFlag");
const { isMongoConnected } = require("../db");

const router = Router();

/** GET /api/analytics?userId=: Pro-only MongoDB aggregate stats. */
router.get("/analytics", requireFlag("pro_analytics"), async (req, res) => {
  if (!isMongoConnected()) return res.status(503).json({ error: "MongoDB unavailable" });

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [totals] = await Task.aggregate([
    {
      $group: {
        _id: null,
        totalTasks: { $sum: 1 },
        completedTasks: { $sum: { $cond: ["$completed", 1, 0] } },
        tasksLast24h: { $sum: { $cond: [{ $gte: ["$createdAt", since] }, 1, 0] } },
        users: { $addToSet: "$userId" },
      },
    },
  ]);
  const totalTasks = totals?.totalTasks ?? 0;
  const completedTasks = totals?.completedTasks ?? 0;
  const yourTasks = await Task.countDocuments({ userId: req.userId ?? "anonymous" });

  res.json({
    totalTasks,
    completedTasks,
    openTasks: totalTasks - completedTasks,
    completionRate: totalTasks ? completedTasks / totalTasks : 0,
    tasksLast24h: totals?.tasksLast24h ?? 0,
    activeUsers: totals?.users?.length ?? 0,
    yourTasks,
  });
});

module.exports = router;
