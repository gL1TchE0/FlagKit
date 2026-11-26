const { Router } = require("express");
const { listUsers } = require("../services/users");

const router = Router();

/** GET /api/users: demo identities for the DevTools user switcher. */
router.get("/users", async (req, res) => {
  const { source, users } = await listUsers();
  res.set("X-Data-Source", source).json(users);
});

module.exports = router;
