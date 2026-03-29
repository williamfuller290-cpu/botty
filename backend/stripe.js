const express = require('express');
const bodyParser = require('body-parser');
const Stripe = require('stripe');

const app = express();
const stripe = new Stripe('YOUR_STRIPE_SECRET_KEY');

// ⚠️ REQUIRED for Stripe webhook
app.use(bodyParser.raw({ type: 'application/json' }));

const endpointSecret = 'YOUR_WEBHOOK_SECRET';

app.post('/webhook', (req, res) => {
  const sig = req.headers['stripe-signature'];

  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
  } catch (err) {
    console.log('❌ Webhook signature failed.');
    return res.sendStatus(400);
  }

  // ✅ PAYMENT SUCCESS
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;

    const discordId = session.metadata.discordId;
    const coins = parseInt(session.metadata.coins);

    console.log(`💰 ${discordId} bought ${coins} coins`);

    // 👉 ADD COINS TO USER HERE
    addCoins(discordId, coins);
  }

  res.sendStatus(200);
});

app.listen(3000, () => console.log('🚀 Webhook running on port 3000'));