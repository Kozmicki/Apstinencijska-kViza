const crypto = require("node:crypto");
const Game = require("../models/Game");
const Payment = require("../models/Payment");
const Participation = require("../models/Participation");
const { isGameExpired } = require("../services/gameTiming");
const { stripe, stripeWebhookSecret, stripePaymentsEnabled } = require("../services/stripe");

const CHECKOUT_WINDOW_SECONDS = 31 * 60;
const PAYMENT_CURRENCY = "eur";

function checkoutRequest(game, origin) {
  return {
    title: game.title,
    code: game.code,
    origin,
    expiresAt: Math.floor(Date.now() / 1000) + CHECKOUT_WINDOW_SECONDS,
    methodTypesParameter: "allowed_payment_method_types",
  };
}

async function findLegacySession(payment) {
  const sessions = stripe.checkout.sessions.list({
    created: { gte: Math.floor(payment.createdAt.getTime() / 1000) - 60 },
    limit: 100,
  });
  let match = null;
  for await (const session of sessions) {
    if (
      session.client_reference_id === String(payment.id) &&
      session.metadata?.paymentId === String(payment.id) &&
      session.metadata?.attemptId === payment.attemptId &&
      session.metadata?.gameId === String(payment.game) &&
      session.metadata?.userId === String(payment.user)
    ) {
      if (match) throw new Error("Pronađeno je više Stripe sesija za isti pokušaj plaćanja.");
      match = session;
    }
  }
  return match;
}

async function createCheckoutSession(req, res) {
  if (req.user.role !== "player") {
    return res.status(403).json({ error: "Samo igrači mogu uplatiti kotizaciju." });
  }
  if (!stripePaymentsEnabled) {
    return res.status(503).json({ error: "Online plaćanje trenutačno nije dostupno." });
  }

  const game = await Game.findOne({ code: req.params.code });
  if (!game) return res.status(404).json({ error: "Igra nije pronađena." });
  if (game.entryFeeCents < 1) {
    return res.status(409).json({ error: "Za ovu igru nije potrebna kotizacija." });
  }
  if (isGameExpired(game)) {
    return res.status(410).json({ error: "Ova igra je završila i više se nije moguće prijaviti." });
  }
  if (await Participation.exists({ game: game.id, user: req.user.id })) {
    return res.status(409).json({ error: "Već ste prijavljeni u ovu igru." });
  }

  let payment = await Payment.findOne({ game: game.id, user: req.user.id });
  if (payment?.status === "paid") {
    return res.status(409).json({ error: "Kotizacija je već plaćena." });
  }

  const requestExpired = payment?.checkoutRequest &&
    payment.checkoutRequest.expiresAt <= Math.floor(Date.now() / 1000);
  const legacyRequest = payment?.checkoutRequest?.methodTypesParameter !== "allowed_payment_method_types";
  if (payment?.status === "pending" && (payment.stripeSessionId || legacyRequest || requestExpired)) {
    const existingSession = payment.stripeSessionId
      ? await stripe.checkout.sessions.retrieve(payment.stripeSessionId)
      : await findLegacySession(payment);
    if (!existingSession) {
      if (!requestExpired) {
        console.error("Nije pronađena Stripe sesija za postojeći pokušaj plaćanja:", payment.id);
        return res.status(409).json({
          error: "Nije moguće sigurno nastaviti prethodni pokušaj plaćanja. Obratite se administratoru radi provjere u Stripeu.",
        });
      }
      await Payment.updateOne(
        { _id: payment.id, attemptId: payment.attemptId, status: "pending", stripeSessionId: null },
        { $set: { status: "expired", checkoutUrl: null } },
      );
      payment = await Payment.findById(payment.id);
    } else {
      if (!payment.stripeSessionId) {
        await Payment.updateOne(
          { _id: payment.id, attemptId: payment.attemptId, status: "pending" },
          { $set: { stripeSessionId: existingSession.id, checkoutUrl: existingSession.url } },
        );
      }
      if (existingSession.status === "open" && existingSession.url) {
        return res.json({ checkoutUrl: existingSession.url });
      }
      if (existingSession.status === "complete" && existingSession.payment_status === "paid") {
        await completePaidSession(existingSession);
        const confirmed = await Payment.findOne({ game: game.id, user: req.user.id, status: "paid" });
        if (!confirmed) {
          return res.status(409).json({ error: "Uplatu nije moguće uskladiti. Obratite se administratoru." });
        }
        return res.json({ joined: true, playerUrl: `/game.html?code=${encodeURIComponent(game.code)}` });
      }
      if (existingSession.status !== "expired") {
        return res.status(409).json({ error: "Uplata se obrađuje. Osvježite stranicu za provjeru statusa." });
      }
      await Payment.updateOne(
        { _id: payment.id, attemptId: payment.attemptId, status: "pending", stripeSessionId: existingSession.id },
        { $set: { status: "expired", checkoutUrl: null } },
      );
      payment = await Payment.findById(payment.id);
    }
  }

  if (!payment) {
    try {
      payment = await Payment.create({
        game: game.id,
        user: req.user.id,
        amountCents: game.entryFeeCents,
        currency: PAYMENT_CURRENCY,
        status: "pending",
        attemptId: crypto.randomUUID(),
        checkoutRequest: checkoutRequest(game, req.app.locals.publicOrigin),
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      payment = await Payment.findOne({ game: game.id, user: req.user.id });
    }
  }
  if (!payment) {
    throw new Error("Nije moguće pripremiti Stripe naplatu.");
  }
  if (payment.status === "paid") {
    return res.status(409).json({ error: "Kotizacija je već plaćena." });
  }
  if (["expired", "refunded"].includes(payment.status)) {
    payment = await Payment.findOneAndUpdate(
      { _id: payment.id, status: payment.status },
      {
        $set: {
          amountCents: game.entryFeeCents,
          currency: PAYMENT_CURRENCY,
          status: "pending",
          attemptId: crypto.randomUUID(),
          checkoutRequest: checkoutRequest(game, req.app.locals.publicOrigin),
          stripeSessionId: null,
          stripeRefundId: null,
          refundReason: null,
          refundParticipation: null,
          paidAt: null,
          refundedAt: null,
          checkoutUrl: null,
        },
      },
      { new: true },
    ) || await Payment.findById(payment.id);
  }
  if (
    !payment ||
    payment.status !== "pending" ||
    payment.checkoutRequest?.methodTypesParameter !== "allowed_payment_method_types"
  ) {
    const error = payment?.status === "refund_failed"
      ? "Povrat nije uspio. Obratite se administratoru."
      : payment?.status === "refund_pending"
        ? "Povrat kotizacije je u obradi. Pričekajte potvrdu prije nove prijave."
        : "Plaćanje se već obrađuje. Osvježite stranicu za provjeru statusa.";
    return res.status(409).json({ error });
  }

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    allowed_payment_method_types: ["card"],
    client_reference_id: payment.id,
    metadata: {
      paymentId: payment.id,
      attemptId: payment.attemptId,
      gameId: String(game.id),
      userId: String(req.user.id),
    },
    line_items: [{
      quantity: 1,
      price_data: {
        currency: payment.currency,
        unit_amount: payment.amountCents,
        product_data: {
          name: `Kotizacija: ${payment.checkoutRequest.title}`,
          description: "Kotizacija za sudjelovanje u kvizu",
        },
      },
    }],
    expires_at: payment.checkoutRequest.expiresAt,
    success_url: `${payment.checkoutRequest.origin}/game.html?code=${encodeURIComponent(payment.checkoutRequest.code)}&payment=success`,
    cancel_url: `${payment.checkoutRequest.origin}/game.html?code=${encodeURIComponent(payment.checkoutRequest.code)}&payment=cancelled`,
  }, { idempotencyKey: `kviza-${payment.id}-${payment.attemptId}` });

  if (!session.url) {
    throw new Error("Stripe nije vratio poveznicu za plaćanje.");
  }
  await Payment.updateOne(
    { _id: payment.id, attemptId: payment.attemptId, status: { $in: ["pending", "paid"] } },
    { $set: { stripeSessionId: session.id, checkoutUrl: session.url } },
  );
  return res.json({ checkoutUrl: session.url });
}

function matchesPaidSession(session, payment) {
  return session.id === payment.stripeSessionId &&
    session.mode === "payment" &&
    session.status === "complete" &&
    session.payment_status === "paid" &&
    session.client_reference_id === String(payment.id) &&
    session.amount_total === payment.amountCents &&
    session.currency === payment.currency &&
    session.metadata?.paymentId === String(payment.id) &&
    session.metadata?.attemptId === payment.attemptId &&
    session.metadata?.gameId === String(payment.game) &&
    session.metadata?.userId === String(payment.user);
}

function paymentIntentId(session) {
  return typeof session.payment_intent === "string"
    ? session.payment_intent
    : session.payment_intent?.id;
}

async function applyRefund(refund, payment) {
  const status = refund.status === "succeeded"
    ? "refunded"
    : ["failed", "canceled"].includes(refund.status) ? "refund_failed" : "refund_pending";
  await Payment.updateOne(
    {
      _id: payment.id,
      attemptId: payment.attemptId,
      status: { $in: ["pending", "refund_pending"] },
      $or: [{ stripeRefundId: null }, { stripeRefundId: refund.id }],
    },
    {
      $set: {
        status,
        stripeRefundId: refund.id,
        refundedAt: status === "refunded" ? new Date() : null,
      },
    },
  );
  return Payment.findById(payment.id);
}

async function applyWithdrawalRefund(refund, payment) {
  const current = await applyRefund(refund, payment);
  if (!current || current.attemptId !== payment.attemptId) {
    const error = new Error("Status uplate se promijenio. Osvježite stranicu.");
    error.status = 409;
    throw error;
  }
  return current;
}

async function removeWithdrawnParticipation(payment) {
  if (!payment.refundParticipation) return;
  await Participation.deleteOne({ _id: payment.refundParticipation, completedAt: null });
  if (await Participation.exists({ _id: payment.refundParticipation, completedAt: { $ne: null } })) {
    if (!payment.stripeRefundId) {
      await Payment.updateOne(
        { _id: payment.id, attemptId: payment.attemptId, status: "refund_pending", stripeRefundId: null },
        { $set: { status: "paid", refundReason: null, refundParticipation: null } },
      );
    }
    const error = new Error("Već ste odigrali ovu igru i ne možete se odjaviti. Ako je povrat pokrenut, obratite se administratoru.");
    error.status = 409;
    throw error;
  }
}

async function withdrawalRefund(payment, participation = null, deadline = null) {
  if (!stripePaymentsEnabled) {
    const error = new Error("Povrat kotizacije trenutačno nije dostupan.");
    error.status = 503;
    throw error;
  }
  if (payment.status === "refund_failed") {
    const error = new Error("Povrat nije uspio. Obratite se administratoru.");
    error.status = 409;
    throw error;
  }
  if (payment.status === "refund_pending" && payment.refundReason !== "withdrawal") {
    const error = new Error("Povrat kotizacije već je u obradi.");
    error.status = 409;
    throw error;
  }
  if (payment.status === "refund_pending" && payment.stripeRefundId) {
    await removeWithdrawnParticipation(payment);
    return applyWithdrawalRefund(await stripe.refunds.retrieve(payment.stripeRefundId), payment);
  }
  if (!["paid", "refund_pending"].includes(payment.status) || !payment.stripeSessionId) {
    const error = new Error("Nije pronađena potvrđena uplata za povrat.");
    error.status = 409;
    throw error;
  }
  const session = await stripe.checkout.sessions.retrieve(payment.stripeSessionId);
  const intentId = paymentIntentId(session);
  if (!matchesPaidSession(session, payment) || !intentId) {
    const error = new Error("Uplatu nije moguće sigurno provjeriti za povrat. Obratite se administratoru.");
    error.status = 409;
    throw error;
  }
  let retrying = payment.status === "refund_pending";
  if (payment.status === "paid") {
    const filter = { _id: payment.id, attemptId: payment.attemptId, status: "paid" };
    if (deadline) filter.$expr = { $lt: ["$$NOW", deadline] };
    const claimed = await Payment.findOneAndUpdate(
      filter,
      { $set: { status: "refund_pending", refundReason: "withdrawal", refundParticipation: participation?._id || null } },
      { new: true },
    );
    retrying = !claimed;
    payment = claimed || await Payment.findById(payment.id);
    if (!claimed && payment?.status === "paid" && deadline && Date.now() >= deadline.getTime()) {
      const error = new Error("Igra je završila prije pokretanja povrata i više se nije moguće odjaviti.");
      error.status = 409;
      throw error;
    }
    if (!payment || payment.status !== "refund_pending" || payment.refundReason !== "withdrawal") {
      if (payment?.status === "refunded" && payment.refundReason === "withdrawal") return payment;
      const error = new Error("Status uplate se promijenio. Osvježite stranicu.");
      error.status = 409;
      throw error;
    }
  }
  await removeWithdrawnParticipation(payment);
  if (retrying) {
    let existing = null;
    for await (const refund of stripe.refunds.list({ payment_intent: intentId, limit: 100 })) {
      if (
        refund.metadata?.paymentId === String(payment.id) &&
        refund.metadata?.attemptId === payment.attemptId &&
        refund.metadata?.checkoutSessionId === session.id
      ) {
        if (existing) {
          const error = new Error("Pronađeno je više povrata za istu uplatu. Obratite se administratoru.");
          error.status = 409;
          throw error;
        }
        existing = refund;
      }
    }
    if (existing) return applyWithdrawalRefund(existing, payment);
  }
  let refund;
  try {
    refund = await stripe.refunds.create(
      {
        payment_intent: intentId,
        metadata: {
          paymentId: payment.id,
          attemptId: payment.attemptId,
          checkoutSessionId: session.id,
        },
      },
      { idempotencyKey: `kviza-withdraw-refund-${session.id}` },
    );
  } catch (error) {
    console.error("Nije moguće potvrditi zahtjev za Stripe povrat:", error);
    const retryError = new Error("Nije moguće potvrditi je li povrat pokrenut. Osvježite stranicu ili pokušajte ponovno; nemojte ponovo uplatiti.");
    retryError.status = 502;
    throw retryError;
  }
  return applyWithdrawalRefund(refund, payment);
}

async function ensurePaidParticipation(payment) {
  const participation = await Participation.findOneAndUpdate(
    { game: payment.game, user: payment.user },
    { $setOnInsert: { game: payment.game, user: payment.user } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  const current = await Payment.findById(payment.id);
  if (current?.attemptId === payment.attemptId && current.status === "paid") return participation;
  if (current?.attemptId === payment.attemptId && current.refundReason === "withdrawal") {
    await Participation.deleteOne({ _id: participation._id, completedAt: null });
  }
  return null;
}

async function completePaidSession(session) {
  const paymentId = session.metadata?.paymentId;
  if (!paymentId) return;

  const payment = await Payment.findById(paymentId);
  if (
    !payment ||
    payment.status === "paid" ||
    ["expired", "refund_pending", "refunded", "refund_failed"].includes(payment.status) ||
    payment.attemptId !== session.metadata?.attemptId ||
    session.client_reference_id !== String(payment.id) ||
    (payment.stripeSessionId && payment.stripeSessionId !== session.id)
  ) return;
  if (
    session.mode !== "payment" ||
    session.status !== "complete" ||
    session.payment_status !== "paid" ||
    session.amount_total !== payment.amountCents ||
    session.currency !== payment.currency ||
    session.metadata?.gameId !== String(payment.game) ||
    session.metadata?.userId !== String(payment.user)
  ) {
    return;
  }

  const game = await Game.findById(payment.game).select("startsAt secondsPerQuestion questions");
  if (!game || isGameExpired(game)) {
    const intentId = paymentIntentId(session);
    if (!intentId) {
      throw new Error("Stripe naplata nema identifikator za automatski povrat.");
    }
    const refund = await stripe.refunds.create(
      {
        payment_intent: intentId,
        metadata: {
          paymentId: payment.id,
          attemptId: payment.attemptId,
          checkoutSessionId: session.id,
        },
      },
      { idempotencyKey: `kviza-late-refund-${session.id}` },
    );
    const refundStatus = refund.status === "succeeded"
      ? "refunded"
      : refund.status === "failed" ? "refund_failed" : "refund_pending";
    await Payment.updateOne(
      { _id: payment.id, attemptId: payment.attemptId, status: { $in: ["pending", "refund_pending"] } },
      {
        $set: {
          status: refundStatus,
          stripeRefundId: refund.id,
          refundReason: "late",
          refundedAt: refundStatus === "refunded" ? new Date() : null,
          stripeSessionId: session.id,
        },
      },
    );
    return;
  }

  const confirmed = await Payment.findOneAndUpdate(
    { _id: payment.id, attemptId: payment.attemptId, status: "pending" },
    { $set: { status: "paid", paidAt: new Date(), stripeSessionId: session.id } },
    { new: true },
  );
  if (confirmed) await ensurePaidParticipation(confirmed);
}

async function webhook(req, res) {
  if (!stripePaymentsEnabled) {
    return res.status(503).send("Online plaćanje nije konfigurirano.");
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.get("stripe-signature"),
      stripeWebhookSecret,
    );
  } catch {
    return res.status(400).send("Neispravan Stripe potpis.");
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await completePaidSession(event.data.object);
  } else if (event.type === "checkout.session.expired") {
    const session = event.data.object;
    await Payment.updateOne(
      { stripeSessionId: session.id, status: "pending" },
      { $set: { status: "expired", checkoutUrl: null } },
    );
  } else if (event.type === "refund.updated" || event.type === "refund.failed") {
    const refund = event.data.object;
    const payment = refund.metadata?.paymentId
      ? await Payment.findOne({
          _id: refund.metadata.paymentId,
          attemptId: refund.metadata.attemptId,
          status: { $in: ["pending", "refund_pending"] },
        })
      : await Payment.findOne({
          stripeRefundId: refund.id,
          status: { $in: ["refund_pending", "refund_failed"] },
        });
    if (payment && (!payment.stripeRefundId || payment.stripeRefundId === refund.id)) {
      await applyRefund(refund, payment);
    }
  } else if (event.type === "transfer.reversed") {
    const transfer = event.data.object;
    if (transfer.metadata?.gameId && transfer.metadata?.awardId) {
      await Game.updateOne(
        { _id: transfer.metadata.gameId, "prizeSettlement.awards": { $elemMatch: {
          _id: transfer.metadata.awardId, status: { $in: ["processing", "transferred"] },
          destination: transfer.destination, amountCents: transfer.amount,
          transferId: { $in: [null, transfer.id] },
        } } },
        { $set: { "prizeSettlement.awards.$.status": "review", "prizeSettlement.awards.$.transferId": transfer.id, "prizeSettlement.awards.$.failureCode": "reversed" } },
      );
    }
  }

  return res.json({ received: true });
}

module.exports = { createCheckoutSession, completePaidSession, withdrawalRefund, ensurePaidParticipation, webhook };
