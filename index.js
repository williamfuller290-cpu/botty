require('dotenv').config();
const fs = require('fs');
const OpenAI = require('openai');

const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require('discord.js');
console.log("STARTING BOT...");
const db = require('./db');
const OWNER_ID = "1189362054239354920"; // seventycom discord id for owner-only commands
const STAFF_ROLE_ID = "1459912870664868115"; // role that can access staff commands

fetch('http://localhost:3002')
  .then(res => res.text())
  .then(data => console.log(data));

async function checkCooldown(userId, type, duration) {
  const [rows] = await db.query(
    'SELECT * FROM cooldowns WHERE user_id = ? AND type = ?',
    [userId, type]
  );

  const now = Date.now();

  if (rows.length === 0) {
    await db.query(
      'INSERT INTO cooldowns (user_id, type, last_used) VALUES (?, ?, ?)',
      [userId, type, now]
    );
    return { allowed: true };
  }

  const last = rows[0].last_used;

  if (now - last < duration) {
    return {
      allowed: false,
      timeLeft: duration - (now - last)
    };
  }

  await db.query(
    'UPDATE cooldowns SET last_used = ? WHERE user_id = ? AND type = ?',
    [now, userId, type]
  );

  return { allowed: true };
}
// ================= DB =================
async function getUser(userId) {
  const [rows] = await db.query(
    'SELECT * FROM balances WHERE user_id = ?',
    [userId]
  );

  if (rows.length === 0) {
    await db.query(
      'INSERT INTO balances (user_id, wallet, bank) VALUES (?, 1000, 0)',
      [userId]
    );
    return { user_id: userId, wallet: 1000, bank: 0 };
  }

  return rows[0];
}
async function logTransaction(userId, type, amount, before, after, targetUserId = null, metadata = null) {
  await db.query(
    `INSERT INTO economy_log 
    (userId, type, amount, balanceBefore, balanceAfter, targetUserId, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, type, amount, before, after, targetUserId, metadata]
  );
}

// ================= CONFIG =================
const prefix = '!';
const TOKEN = process.env.DISCORD_TOKEN;

const COMMAND_CHANNEL_ID = "1485338936644468908";
const EMOTE_CHANNEL_ID = "1485338936644468908";
const NSFW_CHANNEL_ID = "1485359457394364457";

const VERIFIED_FEMALE_ROLE_ID = "1459782233794805847";
const VERIFIED_MALE_ROLE_ID = "1459782152626372721";
const NSFW_ROLE_ID = "1458266389247688816";

// ================= CLIENT =================
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.GuildMembers
  ],
  partials: [Partials.Channel, 
            Partials.Message],
});

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// ================= MEMORY =================

const blackjackGames = new Map();
const imageCache = new Map();

// ================= EMOTES =================
const emotes = {
  // 🌟 SFW
  hug: { text: (a,t)=> t ? `🤗 ${a} hugs ${t}` : `🤗 ${a} needs a hug`, nsfw:false },
  kiss: { text: (a,t)=> t ? `💋 ${a} kisses ${t}` : `💋 ${a} blows a kiss`, nsfw:false },
  pat: { text: (a,t)=> t ? `🐾 ${a} pats ${t}` : `🐾 ${a} pats themselves`, nsfw:false },
  slap: { text: (a,t)=> t ? `💥 ${a} slaps ${t}` : `💥 ${a} swings`, nsfw:false },
  cuddle: { text: (a,t)=> t ? `🤍 ${a} cuddles ${t}` : `🤍 ${a} wants cuddles`, nsfw:false },
  poke: { text: (a,t)=> t ? `👉 ${a} pokes ${t}` : `👉 ${a} pokes the air`, nsfw:false },
  tickle: { text: (a,t)=> t ? `😂 ${a} tickles ${t}` : `😂 ${a} is playful`, nsfw:false },
  feed: { text: (a,t)=> t ? `🍓 ${a} feeds ${t}` : `🍓 ${a} is eating`, nsfw:false },
  smug: { text: (a)=> `😏 ${a} looks smug`, nsfw:false },
  baka: { text: (a,t)=> t ? `😤 ${a} calls ${t} a baka` : `😤 ${a} mutters baka`, nsfw:false },
  wave: { text: (a,t)=> t ? `👋 ${a} waves at ${t}` : `👋 ${a} waves`, nsfw:false },
  highfive: { text: (a,t)=> t ? `🙏 ${a} high-fives ${t}` : `🙏 ${a} goes for a high-five`, nsfw:false },
  handhold: { text: (a,t)=> t ? `🤝 ${a} holds hands with ${t}` : `🤝 ${a} holds their own hand`, nsfw:false },
  nom: { text: (a,t)=> t ? `😋 ${a} noms ${t}` : `😋 ${a} is eating`, nsfw:false },

  // 🔞 NSFW
  waifu: { text: (a)=> `💖 ${a} summoned a waifu`, nsfw:true },
  neko: { text: (a)=> `🐱 ${a} got a neko`, nsfw:true },
  trap: { text: (a)=> `😳 ${a} found a trap`, nsfw:true },
  blowjob: { text: (a,t)=> t ? `🔞 ${a} with ${t}...` : `🔞 ${a} is wild 😳`, nsfw:true },
  breed: { text: (a, t) =>
  t ? `🔞 ${a} is breeding ${t} 🍰` : `🔞 ${a} is feeling... bold 🍰`,
  nsfw: true
}
};
async function getAnimeGif(type, nsfw) {
  try {
    // try waifu.pics first
    const res = await fetch(`https://api.waifu.pics/${nsfw ? 'nsfw' : 'sfw'}/${type}`);
    const data = await res.json();

    if (data.url) return data.url;

    // fallback to nekos.life (anime gifs)
    const alt = await fetch(`https://nekos.life/api/v2/img/${type}`);
    const altData = await alt.json();

    if (altData.url) return altData.url;

    return null;
  } catch {
    return null;
  }
}

// ================= READY =================
client.once('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);

  fetch('http://localhost:3002')
    .then(res => res.text())
    .then(data => console.log('Backend says:', data))
    .catch(err => console.error('Backend error:', err));

  client.user.setPresence({
    activities: [{ name: 'getting touched !help ^-^ ', type: 0 }],
    status: 'dnd'
  });
});

  // your commands continue...
// ================= COMMANDS =================
client.on('messageCreate', async (message) => {
  console.log("BOT INSTANCE:", process.pid);
  console.log("MESSAGE EVENT TRIGGERED");
  console.log("Logged in as", client.user.tag);


const VERIFY_CODE = "XXRAS2231";
const MEMBER_ROLE_ID = "1458266428259172579"; // role given after verification
const VERIFY_CHANNEL_ID = "1468535121048109179"; // channel where users can type the code to get verified



if (message.author.bot) return;

if (
  message.channel.id === VERIFY_CHANNEL_ID &&
  !message.content.startsWith(prefix)
) {

  if (message.content === VERIFY_CODE) {
    const role = message.guild.roles.cache.get(MEMBER_ROLE_ID);

    if (!role) return;

    if (message.member.roles.cache.has(MEMBER_ROLE_ID)) {
      const msg = await message.reply("✅ You're already verified.");
      setTimeout(() => {
        msg.delete().catch(() => {});
        message.delete().catch(() => {});
      }, 5000);
      return;
    }

    try {
      await message.member.roles.add(role);

      const reply = await message.reply("✅ You have been verified!");

      setTimeout(() => {
        reply.delete().catch(() => {});
        message.delete().catch(() => {});
      }, 5000);

    } catch (err) {
      console.error(err);
    }
  }

  return;
}
// ✅ ALWAYS cache attachments (for logging)
if (message.attachments.size > 0) {
  imageCache.set(message.id, {
    attachments: [...message.attachments.values()],
    author: message.author,
    channel: message.channel
  });
}

// ✅ THEN check commands
if (!message.content.startsWith(prefix)) return;
const args = message.content.slice(prefix.length).trim().split(/ +/);
const command = args.shift().toLowerCase();

if (command === 'verify')
   {
  const code = args[0];

  // ❌ No code provided
  if (!code) {
    const reply = await message.reply('❌ Usage: !verify <code>');

    // ⏱ delete both after 5 seconds
    setTimeout(() => {
      message.delete().catch(() => {});
      reply.delete().catch(() => {});
    }, 5000);

    return;
  }

  // ❌ Wrong code
  if (code !== 'XXRAS2231') {
    const reply = await message.reply('❌ Invalid code.');

    setTimeout(() => {
      message.delete().catch(() => {});
      reply.delete().catch(() => {});
    }, 5000);

    return;
  }

  // ✅ Correct code
const role = message.guild.roles.cache.get('1458266428259172579'); // MEMBER_ROLE_ID

if (!role) {
  console.log("❌ Role not found");
  return message.reply("Role not found.");
}

try {
  await message.member.roles.add(role);
  console.log("✅ Role added");

  const reply = await message.reply('✅ You are now verified!');

  setTimeout(() => {
    message.delete().catch(() => {});
    reply.delete().catch(() => {});
  }, 5000);

} catch (err) {
  console.error("❌ Failed to add role:", err);
  message.reply("I couldn't give you the role.");
}
}

// ✅ THEN use it
const allowedEverywhere = ['vm', 'vf', 'verify'];

if (
  !allowedEverywhere.includes(command) &&
  message.channel.id !== COMMAND_CHANNEL_ID &&
  message.channel.id !== NSFW_CHANNEL_ID
) {
  const msg = await message.reply(
    "❌ You can’t use commands here. Please use the designated command channels."
  );

  setTimeout(() => msg.delete().catch(() => {}), 10000);
  return;
}

 // ✅COMAMANDS 
if (command === 'daily') {
  const cooldown = await checkCooldown(message.author.id, 'daily', 86400000); // 24h

  if (!cooldown.allowed) {
    return message.reply(`⏳ Come back in ${formatCooldown(cooldown.timeLeft)}`);
  }

  const amount = Math.floor(Math.random() * 200) + 100;

  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  });

  message.reply(`🎁 You claimed your daily reward: **$${amount}**`);
}
// DAILY
if (command === 'weekly') {
  const cooldown = await checkCooldown(message.author.id, 'weekly', 604800000); // 7 days

  if (!cooldown.allowed) {
    return message.reply(`⏳ Come back in ${formatCooldown(cooldown.timeLeft)}`);
  }

  const amount = Math.floor(Math.random() * 1000) + 500;

  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  });

  message.reply(`📦 Weekly reward: **$${amount}**`);
}
// WEEKLY
if (command === 'monthly') {
  const cooldown = await checkCooldown(message.author.id, 'monthly', 2592000000); // 30 days

  if (!cooldown.allowed) {
    return message.reply(`⏳ Come back in ${formatCooldown(cooldown.timeLeft)}`);
  }

  const amount = Math.floor(Math.random() * 5000) + 2000;

  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  });

  message.reply(`💎 Monthly reward: **$${amount}**`);
}
// MONTHLY
if (command === 'transfer' || command === 'give') {
  const target = message.mentions.users.first();
  const amount = parseInt(args.find(a => !isNaN(a)));

  if (!target || isNaN(amount) || amount <= 0) {
    return message.reply("❌ Usage: !transfer @user <amount>");
  }

  if (target.id === message.author.id) {
    return message.reply("❌ You can't transfer to yourself");
  }

  const sender = await getUser(message.author.id);

  if (sender.wallet < amount) {
    return message.reply("❌ Not enough money");
  }

  // remove from sender
  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount: -amount
    })
  });

  // give to target
  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: target.id,
      amount
    })
  });

  message.reply(`💸 Sent $${amount} to ${target.username}`);
}
// TRANSFER
if (command === 'rob') {
  const target = message.mentions.users.first();

  if (!target || target.id === message.author.id) {
    return message.reply("❌ Mention someone to rob");
  }

const cooldown = await checkCooldown(message.author.id, 'rob', 5000); // 5 seconds

  if (!cooldown.allowed) {
    return message.reply(`⏳ Wait ${formatCooldown(cooldown.timeLeft)}`);
  }

  const success = Math.random() < 0.5;

  if (!success) {
    const fine = Math.floor(Math.random() * 200) + 50;

    await fetch('http://localhost:3002/add-money', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: message.author.id,
        amount: -fine
      })
    });

    return message.channel.send(`🚔 You got caught and lost $${fine}`);
  }

  const victim = await getUser(target.id);
  const stolen = Math.min(victim.wallet, Math.floor(Math.random() * 300) + 100);

  if (stolen <= 0) {
    return message.reply("❌ They have nothing to steal");
  }

  // remove from victim
  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: target.id,
      amount: -stolen
    })
  });

  // give to robber
  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount: stolen
    })
  });

 return message.channel.send(`🕵️ You stole $${stolen} from ${target.username}`);
}
// ROB
const axios = require('axios');

if (command === 'leaderboard') {
  try {
    const res = await axios.get('http://localhost:3002/leaderboard');
    const data = res.data;

    if (!data.length) {
      return message.reply("No leaderboard data yet.");
    }

    let leaderboard = "";

    for (let i = 0; i < data.length; i++) {
      const user = await message.client.users.fetch(data[i].userId).catch(() => null);
      const name = user ? user.username : "Unknown User";

      const medal =
        i === 0 ? "🥇" :
        i === 1 ? "🥈" :
        i === 2 ? "🥉" : `#${i + 1}`;

      leaderboard += `${medal} **${name}** — ${data[i].wallet} coins\n`;
    }

    message.channel.send({
      embeds: [
        {
          title: "💰 Leaderboard",
          description: leaderboard,
          color: 0x9b59b6
        }
      ]
    });

  } catch (err) {
    console.error(err);
    message.reply("Leaderboard failed to load.");
  }
}
// LEADERBOARD

if (command === 'seller') {
  return message.reply("❌ Did you mean `!sellers`?");
}

if (command === 'vm') {
  try {
    if (!message.member.roles.cache.has(STAFF_ROLE_ID)) {
  return message.reply("❌ You need the Staff role to use this command.");
}
    if (!message.guild) return;

    const target = message.mentions.members.first() || message.member;
    const role = message.guild.roles.cache.get(VERIFIED_MALE_ROLE_ID);

    if (!role) return message.reply("❌ Male role not found.");

    // 🔁 TOGGLE
    if (target.roles.cache.has(role.id)) {
      await target.roles.remove(role);
      return message.reply(`❌ Removed male role from ${target.user.tag}`);
    }

    // remove female role if switching
    if (target.roles.cache.has(VERIFIED_FEMALE_ROLE_ID)) {
      await target.roles.remove(VERIFIED_FEMALE_ROLE_ID);
    }

    await target.roles.add(role);

    return message.reply(`👨 ${target.user.tag} now has the male role.`);
  } catch (err) {
    console.error("VM ERROR:", err);
    return message.reply("❌ Failed to update role.");
  }
}

if (command === 'vf') {
  try {
    if (!message.member.roles.cache.has(STAFF_ROLE_ID)) {
  return message.reply("❌ You need the Staff role to use this command.");
}
    if (!message.guild) return;

    const target = message.mentions.members.first() || message.member;
    const role = message.guild.roles.cache.get(VERIFIED_FEMALE_ROLE_ID);

    if (!role) return message.reply("❌ Female role not found.");

    // 🔁 TOGGLE
    if (target.roles.cache.has(role.id)) {
      await target.roles.remove(role);
      return message.reply(`❌ Removed female role from ${target.user.tag}`);
    }

    // remove male role if switching
    if (target.roles.cache.has(VERIFIED_MALE_ROLE_ID)) {
      await target.roles.remove(VERIFIED_MALE_ROLE_ID);
    }

    await target.roles.add(role);

    return message.reply(`👩 ${target.user.tag} now has the female role.`);
  } catch (err) {
    console.error("VF ERROR:", err);
    return message.reply("❌ Failed to update role.");
  }
}
if (command === 'sellers') {

  if (message.channel.id !== NSFW_CHANNEL_ID) {
    const msg = await message.reply("🔞 This command only works in the NSFW channel.");
    setTimeout(() => msg.delete().catch(() => {}), 5000);
    return;
  }

  let currentPage = 0;

  const pages = [
    new EmbedBuilder()
      .setTitle("🛍️ Sellers System")
      .setDescription(
        "**What is a Seller?**\n" +
        "Sellers are trusted members who provide services or content.\n\n" +

        "**🎖️ Seller Role**\n" +
        "<@&1463376596693024809>\n\n" +

        "**📥 How to get it**\n" +
        "Contact <@1189362054239354920>"
      )
      .setColor("Purple"),

    new EmbedBuilder()
      .setTitle("👤 Seller: My.Cxpiid")
      .setDescription(
        "Top seller with high-quality content.\n" +
        "Fast delivery and trusted.\n\n" +
        ""
      )
      .setImage("https://cdn.discordapp.com/attachments/1458266458621608002/1486122588034961659/image.png")
      .setColor("Purple"),

   new EmbedBuilder()
  .setTitle("👤 Seller: Alycia <3")
  .setDescription(
    "🌸 *A shy 19 y/o petite Asian nursing student*\n" +
    "Looking for study buddies… and more? 👀\n\n" +

    "━━━━━━━━━━━━━━━━━━\n" +
    "**✨ What I share**\n" +
    "🔹 Free previews\n" +
    "🔹 Premium NSFW tiers\n" +
    "🔹 Affordable packs\n" +
    "🔹 GFE & more\n\n" +

    "💬 Contact: <@892234444973436929> or **Join my server:** https://discord.gg/c288YEYh2a\n\n"
  )
  .setImage("https://cdn.discordapp.com/attachments/1469218199504687218/1486387948487311502/image25.png")
  .setColor("#6a0dad")

  ];
  
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('prev')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary),

    new ButtonBuilder()
      .setCustomId('next')
      .setEmoji('➡️')
      .setStyle(ButtonStyle.Secondary)
  );

  // set footer before sending
  pages[currentPage].setFooter({
    text: `Page ${currentPage + 1} / ${pages.length}`
  });

  const msg = await message.channel.send({
    embeds: [pages[currentPage]],
    components: [row]
  });

  const collector = msg.createMessageComponentCollector({ time: 60000 });

  collector.on('collect', async (interaction) => {
    try {
      if (!interaction.isButton()) return;
      if (interaction.message.id !== msg.id) return;

      await interaction.deferUpdate();

      if (interaction.customId === 'prev') {
        currentPage = currentPage > 0 ? currentPage - 1 : pages.length - 1;
      }

      if (interaction.customId === 'next') {
        currentPage = currentPage < pages.length - 1 ? currentPage + 1 : 0;
      }

      pages[currentPage].setFooter({
        text: `Page ${currentPage + 1} / ${pages.length}`
      });

      await interaction.message.edit({
        embeds: [pages[currentPage]],
        components: [row]
      });

    } catch (err) {
      console.error("SELLERS BUTTON ERROR:", err);
    }
  });

  collector.on('end', () => {
    msg.edit({ components: [] }).catch(() => {});
  });
}//close sellers command

if (command === 'buy') {

  const embed = new EmbedBuilder()
    .setTitle("💜 Addiction 18+ Coin Shop 💜")
    .setDescription(
      "**💸 Purchase coins below**\n\n" +

      "💰 **500 Coins — $5**\n" +
      "💰 **1200 Coins — $10**\n" +
      "💰 **3000 Coins — $20 🔥 BEST VALUE**\n\n" +

      "━━━━━━━━━━━━━━━━━━\n" +
      "⬇️ Click a button below to purchase ⬇️\n\n" +

      `⚠️ Need help? Contact <@${OWNER_ID}>. ALL SALES ARE FINAL.`
    )
    .setColor("#6a0dad")
    .setImage("https://cdn.discordapp.com/attachments/1458266454947270947/1485870358560247899/content.png") // ✅ YOUR IMAGE HERE
    .setFooter({ text: "🔒 Secure checkout • Instant delivery" })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("500 • $5")
      .setEmoji("💰")
      .setURL("https://buy.stripe.com/cNi14p7NhdjM18ggSf1oI00"),

    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("1200 • $10")
      .setEmoji("💰")
      .setURL("https://buy.stripe.com/aFa6oJebF2F8cQYatR1oI04"),

    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("3000 • $20 🔥")
      .setEmoji("🔥")
      .setURL("https://buy.stripe.com/00w4gB7NhfrUbMUbxV1oI03")
  );

message.channel.send({
    embeds: [embed],
    components: [row]
  });
}

if (command === 'balance') {
  console.log("BALANCE COMMAND TRIGGERED");

  try {
    // ✅ get mentioned user OR fallback to self
    const target = message.mentions.users.first() || message.author;

    const res = await fetch(`http://localhost:3002/balance/${target.id}`);
    const data = await res.json();

    const embed = new EmbedBuilder()
      .setTitle(`💰 ${target.username}'s Balance`)
      .setColor(0x00ff99)
      .addFields(
        { name: "💵 Wallet", value: `$${data.wallet}`, inline: true },
        { name: "🏦 Bank", value: `$${data.bank}`, inline: true }
      )
      .setThumbnail(target.displayAvatarURL())
      .setFooter({ text: `Requested by ${message.author.username}` })
      .setTimestamp();

    return message.channel.send({ embeds: [embed] });

  } catch (err) {
    console.error("FETCH ERROR:", err);
    return message.channel.send('❌ Backend not responding');
  }
}
if (command === 'testcoins') {
  fetch('http://localhost:3002/add-coins', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      userId: message.author.id,
      amount: 100
    })
  });

  message.reply('✅ Added 100 coins');
}

// your commands here
if (command === 'coinflip' || command === 'cf') {
 let bet;

if (args[0] === 'all') {
  const user = await getUser(message.author.id);
  bet = user.wallet;
} else {
  bet = parseInt(args[0]);
}
  const choice = args[1]?.toLowerCase();

  if (!bet || isNaN(bet) || bet <= 0) {
    return message.reply("❌ Usage: !coinflip <amount> <heads/tails>");
  }

  if (!choice || !['heads', 'tails', 'h', 't'].includes(choice)) {
    return message.reply("❌ Choose heads or tails");
  }

  const user = await getUser(message.author.id);

  if (user.wallet < bet) {
    return message.reply("❌ Not enough money");
  }

  // normalize choice
  const playerChoice = (choice === 'h') ? 'heads' : (choice === 't') ? 'tails' : choice;

  // 🎲 flip
  const result = Math.random() < 0.5 ? 'heads' : 'tails';

  let win = playerChoice === result;
  let amount = win ? bet : -bet;

  // update money
  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  });

  // 🎨 embed
  const embed = new EmbedBuilder()
    .setTitle("🪙 Coinflip")
    .setDescription(
      `You chose **${playerChoice}**\n` +
      `Coin landed on **${result}**\n\n` +
      (win ? `✅ You won **$${bet}**` : `❌ You lost **$${bet}**`)
    )
    .setColor(win ? "Green" : "Red")
    .setTimestamp();

  message.channel.send({ embeds: [embed] });
}

if (command === 'blackjack') {
let bet;

if (args[0] === 'all') {
  const user = await getUser(message.author.id);
  bet = user.wallet;
} else {
  bet = parseInt(args[0]);
}

 if (!bet || isNaN(bet) || bet <= 0) {
  return message.reply("❌ Usage: !blackjack <amount | all>");
}

  const user = await getUser(message.author.id);

  if (user.wallet < bet) {
    return message.reply("❌ Not enough money");
  }

  const playerHand = [drawCard(), drawCard()];
  const dealerHand = [drawCard(), drawCard()];

 blackjackGames.set(message.author.id, {
  userId: message.author.id, // 👈 REQUIRED
  bet,
  playerHand,
  dealerHand
});

  const embed = new EmbedBuilder()
    .setTitle("🃏 Blackjack")
    .setDescription(
      `Your hand: ${playerHand.join(", ")} (${getValue(playerHand)})\n` +
      `Dealer: ${dealerHand[0]}, ?`
    )
    .setColor("Green");

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('bj_hit')
      .setLabel('Hit')
      .setStyle(ButtonStyle.Success),

    new ButtonBuilder()
      .setCustomId('bj_stand')
      .setLabel('Stand')
      .setStyle(ButtonStyle.Danger)
  );

 message.channel.send({
    embeds: [embed],
    components: [row]
  });
}
if (command === 'givemoney') {

  // 🔒 optional: owner only
  if (message.author.id !== OWNER_ID) {
    return message.reply("❌ You can't use this command");
  }

  const amount = parseInt(args[0]);

  if (isNaN(amount) || amount <= 0) {
    return message.reply("❌ Usage: !givemoney <amount>");
  }

  await fetch('http://localhost:3002/add-money', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  });

  message.reply(`💸 Gave yourself $${amount}`);
}

if (command === 'deposit') {
  const amount = parseInt(args[0]);

  fetch('http://localhost:3002/deposit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  })
  .then(res => res.json())
  .then(data => {
    if (!data.success) return message.reply('❌ Not enough money');

    message.reply(`🏦 Deposited $${amount}`);
  });
}

if (command === 'withdraw') {
  const amount = parseInt(args[0]);

  fetch('http://localhost:3002/withdraw', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      userId: message.author.id,
      amount
    })
  })
  .then(res => res.json())
  .then(data => {
    if (!data.success) return message.reply('❌ Not enough in bank');

    message.reply(`💸 Withdrew $${amount}`);
  });
}


// help command 
if (command === 'help') {
  return sendHelpMenu(message);
}
  // cache images
  if (message.attachments.size > 0) {
    imageCache.set(message.id, {
      attachments: [...message.attachments.values()],
      author: message.author,
      channel: message.channel
    });
  }

if (emotes[command]) {
  const target = message.mentions.users.first();
  const emote = emotes[command];

  if (emote.nsfw && !message.member.roles.cache.has(NSFW_ROLE_ID)) {
    return message.reply("🔞 you need the 18+ role");
  }

  const text = emote.text(
    message.author.username,
    target ? target.username : null
  );

 if (command === 'breed') {

  if (message.author.id !== OWNER_ID) {
    return message.reply("❌ You are not allowed to use this command.");
  }

  return message.channel.send({
    embeds: [
      new EmbedBuilder()
        .setDescription(text)
        .setColor(0xff69b4)
        .setImage("attachment://cake.gif")
    ],
    files: [
      {
        attachment: "https://media1.tenor.com/m/C-etwtMv9EEAAAAd/cake-icing.gif",
        name: "cake.gif"
      }
    ]
  });
}

  const gif = await getAnimeGif(command, emote.nsfw);

  const embed = new EmbedBuilder()
    .setDescription(text)
    .setColor(0xff69b4);

  if (gif) embed.setImage(gif);

  return message.channel.send({ embeds: [embed] });
}

}); // ✅ CLOSE messageCreate
client.on('interactionCreate', async interaction => {
  if (!interaction.isButton()) return;
  if (!interaction.inGuild()) return;

  if (interaction.customId !== 'bj_hit' && interaction.customId !== 'bj_stand') return;

  await interaction.deferUpdate(); // 🔥 REQUIRED

  const userId = interaction.user.id;
  const game = blackjackGames.get(userId);

  if (!game) {
    return interaction.followUp({ content: "❌ No active game", ephemeral: true });
  }

  if (interaction.user.id !== game.userId) {
    return interaction.followUp({
      content: "❌ This isn't your game",
      ephemeral: true
    });
  }

  // ================= HIT =================
  if (interaction.customId === 'bj_hit') {
    game.playerHand.push(drawCard());

    const value = getValue(game.playerHand);

    if (value > 21) {
      blackjackGames.delete(userId);

      await fetch('http://localhost:3002/add-money', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amount: -game.bet
        })
      });

     const embed = new EmbedBuilder()
  .setTitle("🃏 Blackjack — Bust")
  .setDescription(
    `Your hand: ${game.playerHand.join(", ")} (${value})\n\n` +
    `💥 You busted and lost **$${game.bet}**`
  )
  .setColor("Red");

return interaction.editReply({
  embeds: [embed],
  components: []
});
    }

    const embed = new EmbedBuilder()
      .setTitle("🃏 Blackjack")
      .setDescription(
        `Your hand: ${game.playerHand.join(", ")} (${value})\n` +
        `Dealer: ${game.dealerHand[0]}, ?`
      )
      .setColor("Green");

    return interaction.editReply({
      embeds: [embed],
      components: interaction.message.components
    });
  }

  // ================= STAND =================
  if (interaction.customId === 'bj_stand') {
    let dealerValue = getValue(game.dealerHand);

    while (dealerValue < 17) {
      game.dealerHand.push(drawCard());
      dealerValue = getValue(game.dealerHand);
    }

    const playerValue = getValue(game.playerHand);

    let result;
    let payout = 0;

    if (dealerValue > 21 || playerValue > dealerValue) {
      result = "✅ You win!";
      payout = game.bet;
    } else if (playerValue === dealerValue) {
      result = "🤝 Tie";
    } else {
      result = "❌ You lose";
      payout = -game.bet;
    }

    blackjackGames.delete(userId);

    if (payout !== 0) {
      await fetch('http://localhost:3002/add-money', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          amount: payout
        })
      });
    }

    let color = "Red";
if (result.includes("win")) color = "Green";
if (result.includes("Tie")) color = "Yellow";

const embed = new EmbedBuilder()
  .setTitle("🃏 Blackjack — Result")
  .setDescription(
    `Your hand: ${game.playerHand.join(", ")} (${playerValue})\n` +
    `Dealer: ${game.dealerHand.join(", ")} (${dealerValue})\n\n` +
    `${result}`
  )
  .setColor(color);

return interaction.editReply({
  embeds: [embed],
  components: []
});
  }
});

//  LOGGING CODE HERE
// ✅ OUTSIDE messageCreate
client.on('messageDelete', async (message) => {
  console.log("DELETE EVENT TRIGGERED");
console.log("Channel:", message.channel?.name);

  if (!message.guild) return;

  if (message.partial) {
    try {
      await message.fetch();
    } catch (err) {
      console.log("Could not fetch deleted message");
      return;
    }
  }

  const LOG_CHANNEL_ID = "1458266456692097272";

const logChannel = message.guild.channels.cache.get(LOG_CHANNEL_ID);

  if (!logChannel) return;

let attachmentArray = [...message.attachments.values()].map(a => a.url);

const cached = imageCache.get(message.id);
if (attachmentArray.length === 0 && cached) {
  attachmentArray = cached.attachments.map(a => a.url);
}

const firstImage = attachmentArray[0]; // 👈 for embed preview
const attachmentText = attachmentArray.join("\n");

// ✅ fallback to cache if nothing found

 const embed = new EmbedBuilder()
 .addFields(
  {
    name: "User",
    value: message.author
      ? `${message.author.tag} (${message.author.id})`
      : "Unknown",
    inline: true
  },
  {
    name: "Channel",
    value: message.channel
      ? `<#${message.channel.id}>`
      : "Unknown",
    inline: true
  },
  {
    name: "Content",
    value: message.content?.slice(0, 1024) || "No text",
    inline: false
  },
  {
    name: "Attachments",
    value: attachmentText?.slice(0, 1024) || "None",
    inline: false
  }
)
  .setColor("Red")
  .setTimestamp();

// 🔥 THIS LINE MAKES IMAGE SHOW
if (firstImage) embed.setImage(firstImage);

// just send ONE embed
await logChannel.send({ embeds: [embed] });
});


//test coins callback ping from bot to backend

client.login(TOKEN);

// functions (helpers) — checkCooldown is defined earlier to avoid duplication

function drawCard() {
  const cards = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
  return cards[Math.floor(Math.random() * cards.length)];
}

function getValue(hand) {
  let value = 0;
  let aces = 0;

  for (const card of hand) {
    if (['J','Q','K'].includes(card)) value += 10;
    else if (card === 'A') {
      value += 11;
      aces++;
    } else value += parseInt(card);
  }

  while (value > 21 && aces > 0) {
    value -= 10;
    aces--;
  }

  return value;
}

function formatCooldown(ms) {
  const sec = Math.ceil(ms / 1000);
  if (sec < 60) return `${sec}s`;

  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${rem}s`;
}

const helpData = {
  home: [
    [
      '🌟 Emotes (SFW)',
      '🔞 NSFW',
      '💰 Economy',
      '🎮 Games',
      '🎭 Roles'
    ]
  ],

  emotes: [
    ['hug','kiss','pat','slap','cuddle','poke'],
    ['tickle','feed','smug','baka','wave','highfive'],
    ['handhold','nom']
  ],

  nsfw: [
    ['waifu','neko','trap','blowjob']
  ],

  economy: [
    ['balance','daily','weekly','monthly'],
    ['deposit','withdraw','transfer','rob','lb']
  ],

  games: [
    ['blackjack']
  ],

  roles: [
    ['vf','vm']
  ]
};

function getCategoryTitle(category) {
  return {
    home: '🏠 Help Menu',
    emotes: '🌟 SFW Emotes',
    nsfw: '🔞 NSFW Commands',
    economy: '💰 Economy',
    games: '🎮 Games',
    roles: '🎭 Roles'
  }[category];
}

async function sendHelpMenu(message, category = 'home') {

  const embed = new EmbedBuilder()
    .setTitle('📖 Bot Help Menu')
    .setDescription(getHelpText(category))
    .setColor(0x5865F2);

  const select = new StringSelectMenuBuilder()
    .setCustomId('help_select')
    .setPlaceholder('Choose a category...')
    .addOptions([
      { label: 'Home', value: 'home', emoji: '🏠' },
      { label: 'SFW Emotes', value: 'emotes', emoji: '🌟' },
      { label: 'NSFW Emotes', value: 'nsfw', emoji: '🔞' },
      { label: 'Economy', value: 'economy', emoji: '💰' },
      { label: 'Games', value: 'games', emoji: '🎮' },
      { label: 'Roles', value: 'roles', emoji: '🎭' }
    ]);

  const row = new ActionRowBuilder().addComponents(select);

  message.channel.send({
    embeds: [embed],
    components: [row]
  });
}

function getHelpText(category) {
  switch (category) {

    case 'emotes':
      return `
🌟 **SFW Emotes**
\`!hug\` \`!kiss\` \`!pat\` \`!slap\`
\`!cuddle\` \`!poke\` \`!tickle\`
\`!feed\` \`!smug\` \`!baka\`
`;

    case 'nsfw':
      return `
🔞 **NSFW Emotes**
\`!waifu\` \`!neko\` \`!trap\` \`!blowjob\`
`;

    case 'economy':
      return `
💰 **Economy**
\`!balance\` \`!daily\` \`!weekly\`
\`!monthly\` \`!deposit\` \`!withdraw\`
\`!transfer\` \`!rob\` \`!lb\`
`;

    case 'games':
      return `
🎮 **Games**
\`!blackjack\`
`;

    case 'roles':
      return `
🎭 **Roles**
\`!vf\` \`!vm\`
`;

    default:
      return `
Select a category below to view the commands

**The bot's prefix is:** \`${prefix}\` (Message commands)   

Looking for more information?  
\`${prefix}help <command>\`

━━━━━━━━━━━━━━━━━━━━━━

💰 **Economy**
\`balance\` \`daily\` \`weekly\` \`monthly\`  
\`deposit\` \`withdraw\` \`transfer\` \`rob\` \`lb\`

🌟 **SFW Emotes**
\`hug\` \`kiss\` \`pat\` \`slap\` \`cuddle\`  
\`poke\` \`tickle\` \`feed\` \`smug\` \`baka\`

🔞 **NSFW Emotes** (only avaliable to Verified 18+ Members)
\`waifu\` \`neko\` \`trap\` \`blowjob\`

🎮 **Games**
\`blackjack\`

🎭 **MODERATION ROLES**
\`vf\` \`vm\`
`;
  }
}
