const mysql = require('mysql2/promise');

// Create a connection pool (better than single connection)
const db = mysql.createPool({
 host: '127.0.0.1',
  user: 'root',
  password: 'ballsack123',  // XAMPP default is empty
  database: 'discord_bot',

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Optional: test connection on startup
(async () => {
  try {
    const connection = await db.getConnection();
    console.log("✅ MySQL Connected");
    connection.release();
  } catch (err) {
    console.error("❌ MySQL Connection Failed:", err);
  }
})();

module.exports = db;