const Stripe = require("stripe");
const { stripeSecretKey, stripeWebhookSecret } = require("../config/env");

const stripe = stripeSecretKey ? new Stripe(stripeSecretKey) : null;
const stripePaymentsEnabled = Boolean(stripe && stripeWebhookSecret);

module.exports = { stripe, stripeWebhookSecret, stripePaymentsEnabled };
