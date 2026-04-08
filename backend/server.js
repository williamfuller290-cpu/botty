require("dotenv").config();

const express = require("express");

// ✅ RIGHT HERE
const stripe = require('stripe')(process.env.STRIPE_SECRET);
const app = express();
console.log("USING KEY:", process.env.STRIPE_SECRET);
console.log("THIS FILE IS RUNNING");

app.use((req, res, next) => {
  if (req.originalUrl === '/webhook') {
    next();
  } else {
    express.json()(req, res, next);
  }
});


app.post('/add-money', (req, res) => {
  const { userId, amount } = req.body;

 db.query(
  'INSERT INTO balances (user_id, wallet) VALUES (?, ?) ON DUPLICATE KEY UPDATE wallet = wallet + ?',
  [userId, amount, amount],
    (err) => {
      if (err) {
        console.error(err);
        return res.status(500).json({ error: err });
      }
      res.json({ success: true });
    }
  );
});

const mysql = require('mysql2');

const db = mysql.createConnection({
  host: '127.0.0.1',
user: 'botuser',
password: 'ballsack123',
database: 'botty',
port: 3306
});

db.connect(err => {
  if (err) console.error('❌ MySQL error:', err);
  else console.log('✅ Backend MySQL connected');
});



//

app.post('/add-money', (req, res) => {
  const { userId, amount } = req.body;

  db.query(
    'INSERT INTO users (userId, wallet) VALUES (?, ?) ON DUPLICATE KEY UPDATE wallet = wallet + ?',
    [userId, amount, amount],
    (err) => {
      if (err) return res.status(500).json({ error: err });
      res.json({ success: true });
    }
  );
});

app.post('/deposit', async (req, res) => {
  try {
    const { userId, amount } = req.body;

    const [rows] = await db.promise().query(
      'SELECT wallet, bank FROM balances WHERE user_id = ?',
      [userId]
    );

    if (!rows.length) {
      return res.json({ success: false });
    }

    if (rows[0].wallet < amount) {
      return res.json({ success: false });
    }

    //  remove from wallet
    await db.promise().query(
      'UPDATE balances SET wallet = wallet + ? WHERE user_id = ?',
      [amount, userId]
    );

    //  add to bank
    await db.promise().query(
   'UPDATE balances SET wallet = wallet + ? WHERE user_id = ?'
      [amount, userId]
    );

    return res.json({ success: true });

  } catch (err) {
    console.error("DEPOSIT ERROR:", err);
    return res.status(500).json({ success: false });
  }
});

app.post('/withdraw', (req, res) => {
  const { userId, amount } = req.body;

  db.query(
    'UPDATE balances SET wallet = wallet + ? WHERE user_id = ?',
   [amount, amount, userId, amount],
    (err, result) => {
      if (err) return res.status(500).json({ error: err });

      if (result.affectedRows === 0) {
        return res.json({ success: false });
      }

      res.json({ success: true });
    }
  );
});
// stripe payments


// webhook handler
app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      req.headers['stripe-signature'],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    console.error("❌ Webhook signature failed:", err.message);
    return res.sendStatus(400);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;

    const userId = session.metadata.userId;
    const coins = parseInt(session.metadata.coins);

    console.log(`💰 PAYMENT SUCCESS: ${userId} bought ${coins}`);

    // ✅ SAVE TO DB (wallet)
   db.query(
  `INSERT INTO users (userId, wallet)
   VALUES (?, ?)
   ON DUPLICATE KEY UPDATE wallet = wallet + ?`,
  [userId, coins, coins],
  (err) => {
    if (err) console.error("DB ERROR:", err);
    else console.log("✅ Coins added safely");
  }
);
  }

  res.sendStatus(200);
});

console.log("STRIPE KEY:", process.env.STRIPE_SECRET);

// Removed duplicate ESM import and server block to avoid redeclaring `app` and mixing CommonJS/ESM.


app.post('/create-checkout', async (req, res) => {
  const { userId, pack } = req.body;

  const packages = {
    500: 500,
    1000: 1000,
    2000: 1800
  };

  const price = packages[pack];

  if (!price) {
    return res.status(400).json({ error: "Invalid package" });
  }

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',

      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `${pack} Coins`,
            },
            unit_amount: price,
          },
          quantity: 1,
        },
      ],

      metadata: {
        userId,
        coins: pack
      },

      success_url: 'https://discord.com',
      cancel_url: 'https://discord.com'
    });

    res.json({ url: session.url });

  } catch (err) {
    console.error(err);
    res.status(500).send("Stripe error");
  }
});
app.get('/leaderboard', (req, res) => {
  console.log("🔥 LEADERBOARD HIT");

  db.query(
    'SELECT userId, wallet FROM users ORDER BY wallet DESC LIMIT 10',
    (err, results) => {
      if (err) {
        console.error(err);
        return res.status(500).send('Leaderboard failed to load');
      }

      res.json(results);
    }
  );
});
app.get('/', (req, res) => {
  res.send('Server working');
});

// test route
const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
  console.log(`✅ Backend running on port ${PORT}`);
});
//

app.get('/balance/:id', async (req, res) => {
  try {
    const userId = req.params.id;

    const [rows] = await db.promise().query(
      'SELECT wallet, bank FROM balances WHERE user_id = ?',
      [userId]
    );

    if (rows.length === 0) {
      await db.promise().query(
        'INSERT INTO balances (user_id, wallet, bank) VALUES (?, 1000, 0)',
        [userId]
      );

      return res.json({ wallet: 1000, bank: 0 });
    }

    return res.json({
      wallet: rows[0].wallet || 0,
      bank: rows[0].bank || 0
    });

  } catch (err) {
    console.error("BALANCE ERROR:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
});
