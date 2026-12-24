require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    multipleStatements: true
  });

  const check = await connection.query('SELECT 1 + 2 AS three');
  console.log(`Database connected: ${check[0][0].three}`);

  const schemaPath = path.join(__dirname, '..', 'database', 'schema.sql');
  let schema = fs.readFileSync(schemaPath, 'utf8')
    .replace(/^CREATE DATABASE[^;]*;/mi, '')
    .replace(/^USE[^;]*;/mi, '');

  const statements = schema.split(/;\s*(?:\r?\n|$)/).map(statement => statement.trim()).filter(Boolean);
  for (const statement of statements) {
    try {
      await connection.query(statement);
    } catch (error) {
      if (error.code !== 'ER_TABLE_EXISTS_ERROR') throw error;
    }
  }

  const [subjectColumns] = await connection.query("SHOW COLUMNS FROM subjects LIKE 'active'");
  if (!subjectColumns.length) {
    await connection.query('ALTER TABLE subjects ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE');
  }

  const [attendanceMarkedAtColumns] = await connection.query("SHOW COLUMNS FROM attendance LIKE 'marked_at'");
  if (!attendanceMarkedAtColumns.length) {
    await connection.query('ALTER TABLE attendance ADD COLUMN marked_at DATETIME NULL DEFAULT NULL');
  }

  await connection.query("INSERT IGNORE INTO roles(name) VALUES ('admin'), ('teacher')");
  await connection.query("INSERT IGNORE INTO academic_sessions(name, is_current) VALUES ('2026-2027', TRUE)");

  const [roleRows] = await connection.query("SELECT id, name FROM roles");
  const adminRole = roleRows.find(role => role.name === 'admin')?.id;
  const teacherRole = roleRows.find(role => role.name === 'teacher')?.id;

  const [adminRows] = await connection.query(
    'SELECT id, role_id FROM users WHERE email=? OR username=?',
    ['admin@RSA.com', 'admin']
  );
  if (adminRows.some(user => user.role_id !== adminRole)) {
    throw new Error('The initial admin username or email is already used by a non-admin account');
  }
  if (!adminRows.length) {
    const adminPassword = process.env.INITIAL_ADMIN_PASSWORD;
    if (!adminPassword || adminPassword.length < 12) {
      throw new Error('Set INITIAL_ADMIN_PASSWORD to a unique password with at least 12 characters');
    }
    await connection.query(
      'INSERT INTO users(role_id, username, password_hash, full_name, email, active) VALUES (?, ?, ?, ?, ?, TRUE)',
      [adminRole, 'admin', await bcrypt.hash(adminPassword, 12), 'Administrator', 'admin@RSA.com']
    );
  }

  const [teacherUsers] = await connection.query(
    'SELECT id, role_id FROM users WHERE email=? OR username=?',
    ['SalmanAdeeb@rsa.com', 'salmanadeeb']
  );
  if (teacherUsers.some(user => user.role_id !== teacherRole)) {
    throw new Error('The initial teacher username or email is already used by a non-teacher account');
  }
  let teacherUserId;
  if (teacherUsers.length) {
    teacherUserId = teacherUsers[0].id;
  } else {
    const teacherPassword = process.env.INITIAL_TEACHER_PASSWORD;
    if (!teacherPassword || teacherPassword.length < 12) {
      throw new Error('Set INITIAL_TEACHER_PASSWORD to a unique password with at least 12 characters');
    }
    const [result] = await connection.query(
      'INSERT INTO users(role_id, username, password_hash, full_name, email, active) VALUES (?, ?, ?, ?, ?, TRUE)',
      [teacherRole, 'salmanadeeb', await bcrypt.hash(teacherPassword, 12), 'Salman Adeeb', 'SalmanAdeeb@rsa.com']
    );
    teacherUserId = result.insertId;
  }

  const [teacherRows] = await connection.query('SELECT id FROM teachers WHERE user_id=?', [teacherUserId]);
  if (!teacherRows.length) {
    await connection.query(
      'INSERT INTO teachers(user_id, name, email, active) VALUES (?, ?, ?, TRUE)',
      [teacherUserId, 'Salman Adeeb', 'SalmanAdeeb@rsa.com']
    );
  } else {
    await connection.query(
      'UPDATE teachers SET name=?, email=?, active=TRUE WHERE id=?',
      ['Salman Adeeb', 'SalmanAdeeb@rsa.com', teacherRows[0].id]
    );
  }

  console.log('Accounts ready');
  await connection.end();
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
