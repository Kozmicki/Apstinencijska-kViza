const User = require("../models/User");
const { stripe, stripePaymentsEnabled } = require("../services/stripe");

async function connectStatus(req, res) {
  if (req.user.role !== "player") return res.status(403).json({ error: "Račun za nagrade namijenjen je igračima." });
  if (!stripePaymentsEnabled) return res.status(503).json({ error: "Stripe trenutačno nije konfiguriran." });
  const user = await User.findById(req.user.id).select("+stripeConnectAccountId");
  if (!user.stripeConnectAccountId) return res.json({ status: "unconnected" });
  const account = await stripe.accounts.retrieve(user.stripeConnectAccountId);
  return res.json({
    status: account.capabilities?.transfers === "active" && account.payouts_enabled ? "ready" : "incomplete",
  });
}

async function connectOnboarding(req, res) {
  if (req.user.role !== "player") return res.status(403).json({ error: "Račun za nagrade namijenjen je igračima." });
  if (!stripePaymentsEnabled) return res.status(503).json({ error: "Stripe trenutačno nije konfiguriran." });
  const user = await User.findById(req.user.id).select("+stripeConnectAccountId");
  let accountId = user.stripeConnectAccountId;
  if (!accountId) {
    let existing = null;
    for await (const account of stripe.accounts.list({ limit: 100 })) {
      if (account.metadata?.kvizaUserId !== String(user.id)) continue;
      if (existing) {
        console.error(`Pronađeno je više Stripe Connect računa za korisnika ${user.id}.`);
        return res.status(409).json({ error: "Račun za isplatu zahtijeva provjeru administratora." });
      }
      existing = account;
    }
    const account = existing || await stripe.accounts.create({
      type: "express",
      capabilities: { transfers: { requested: true } },
      metadata: { kvizaUserId: String(user.id) },
    }, { idempotencyKey: `kviza-connect-${user.id}` });
    await User.updateOne(
      { _id: user.id, stripeConnectAccountId: null },
      { $set: { stripeConnectAccountId: account.id } },
    );
    const saved = await User.findById(user.id).select("+stripeConnectAccountId");
    if (saved.stripeConnectAccountId !== account.id) {
      console.error(`Stripe Connect račun za korisnika ${user.id} se promijenio tijekom povezivanja.`);
      return res.status(409).json({ error: "Račun za isplatu zahtijeva provjeru administratora." });
    }
    accountId = account.id;
  }
  const origin = req.app.locals.publicOrigin;
  const link = await stripe.accountLinks.create({
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${origin}/player.html?connect=refresh`,
    return_url: `${origin}/player.html?connect=return`,
  });
  return res.json({ url: link.url });
}

module.exports = { connectStatus, connectOnboarding };
