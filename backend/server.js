require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const fs = require('fs');
const db = require('./config/db');
const { authenticate, authorize } = require('./middleware/auth');
const { validReportDateRange, sendPdfReport, sendAssessmentResultsPdf } = require('./utils/report-pdf');

const app = express();
app.use(helmet({ crossOriginResourcePolicy: false }));
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin))
}));
app.use(express.json({ limit: '10mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300 }));

const registrationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10 });

async function logActivity(userId, action, details) {
  await db.execute('INSERT INTO activity_logs(user_id, action, details) VALUES (?, ?, ?)', [userId, action, details]);
}

function isValidAccountPassword(password) {
  return typeof password==='string'&&password.length>=12&&Buffer.byteLength(password,'utf8')<=72;
}

async function teacherMayUseAssessment(executor, userId, classId, subjectId) {
  const [rows] = await executor.execute(`
    SELECT t.id
    FROM teachers t
    JOIN teacher_subject_assignments tsa ON tsa.teacher_id=t.id AND tsa.subject_id=?
    JOIN class_subjects cs ON cs.class_id=? AND cs.subject_id=tsa.subject_id
    WHERE t.user_id=? AND t.active=TRUE
    LIMIT 1
  `, [subjectId, classId, userId]);
  return rows.length > 0;
}

async function teacherMayUseClass(executor, userId, classId) {
  const [rows] = await executor.execute(`
    SELECT t.id
    FROM teachers t
    JOIN teacher_subject_assignments tsa ON tsa.teacher_id=t.id
    JOIN class_subjects cs ON cs.subject_id=tsa.subject_id AND cs.class_id=?
    WHERE t.user_id=? AND t.active=TRUE
    LIMIT 1
  `, [classId, userId]);
  return rows.length > 0;
}

app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (error) {
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});

app.post('/api/auth/register', registrationLimiter, async (req, res, next) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!name || name.length > 150) return res.status(400).json({ message: 'Name is required and must be 150 characters or fewer' });
  if (!/^[a-z0-9._-]{3,100}$/.test(username)) return res.status(400).json({ message: 'Username must be 3-100 characters and use letters, numbers, dots, underscores, or hyphens' });
  if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: 'Enter a valid email address' });
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) return res.status(400).json({ message: 'Password must be at least 8 characters and no more than 72 bytes' });

  const passwordHash = await bcrypt.hash(password, 12);
  const connection = await db.getConnection();
  try {
    const [existing] = await connection.execute('SELECT id FROM users WHERE username=? OR email=? LIMIT 1', [username, email]);
    if (existing.length) return res.status(409).json({ message: 'An account with that username or email already exists' });

    const [roles] = await connection.execute("SELECT id FROM roles WHERE name='teacher' LIMIT 1");
    if (!roles.length) throw new Error('Teacher role is not configured');

    await connection.beginTransaction();
    const [user] = await connection.execute(
      'INSERT INTO users(role_id,username,password_hash,full_name,email) VALUES (?,?,?,?,?)',
      [roles[0].id, username, passwordHash, name, email]
    );
    await connection.execute('INSERT INTO teachers(user_id,name,email) VALUES (?,?,?)', [user.insertId, name, email]);
    await connection.commit();
    res.status(201).json({ message: 'Account created. You can now sign in.' });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'An account with that username or email already exists' });
    next(error);
  } finally {
    connection.release();
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const identifier = (req.body.username || req.body.email || '').trim().toLowerCase();
    const { password } = req.body;
    if (!identifier || !password) return res.status(400).json({ message: 'Email or username and password are required' });
    const [rows] = await db.execute(
      `SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id=u.role_id WHERE (LOWER(u.username)=? OR LOWER(u.email)=?) AND u.active=TRUE`,
      [identifier, identifier]
    );
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }
    const user = rows[0];
    const token = jwt.sign({ id: user.id, role: user.role, name: user.full_name }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
    await logActivity(user.id, 'login', `Logged in from ${req.ip}`);
    res.json({ token, user: { id: user.id, name: user.full_name, role: user.role, username: user.username } });
  } catch (error) { next(error); }
});

app.post('/api/auth/change-password', authenticate, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 8) return res.status(400).json({ message: 'New password must be at least 8 characters' });
    const [rows] = await db.execute('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
    if (!rows.length || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) return res.status(400).json({ message: 'Current password is incorrect' });
    await db.execute('UPDATE users SET password_hash=? WHERE id=?', [await bcrypt.hash(newPassword, 12), req.user.id]);
    res.json({ message: 'Password changed successfully' });
  } catch (error) { next(error); }
});

app.get('/api/dashboard', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [counts] = await db.execute(`
      SELECT
        (SELECT COUNT(*) FROM students WHERE status='active') AS students,
        (SELECT COUNT(*) FROM classes WHERE active=TRUE) AS classes,
        (SELECT COUNT(*) FROM teachers WHERE active=TRUE) AS teachers,
        (SELECT COUNT(*) FROM attendance WHERE attendance_date=CURDATE() AND status='present') AS present_today,
        (SELECT COUNT(*) FROM attendance WHERE attendance_date=CURDATE() AND status='absent') AS absent_today,
        (SELECT COUNT(*) FROM attendance WHERE attendance_date=CURDATE() AND status='leave') AS leave_today,
        COALESCE((SELECT SUM(amount) FROM fee_payments),0) AS fees_received,
        COALESCE((SELECT SUM(amount) FROM other_income),0) AS other_income,
        COALESCE((SELECT SUM(amount) FROM expenses),0) AS expenses
    `);
    const [recentStudents] = await db.execute(`SELECT s.id,s.name,s.roll_number,c.name AS class_name,s.created_at FROM students s LEFT JOIN classes c ON c.id=s.class_id ORDER BY s.id DESC LIMIT 6`);
    const [monthlyFees] = await db.execute(`SELECT DATE_FORMAT(payment_date,'%b') month_name, SUM(amount) total FROM fee_payments WHERE payment_date >= DATE_SUB(CURDATE(),INTERVAL 6 MONTH) GROUP BY month_name, MONTH(payment_date) ORDER BY MONTH(payment_date)`);
    const [monthlyExpenses] = await db.execute(`SELECT DATE_FORMAT(expense_date,'%b') month_name, SUM(amount) total FROM expenses WHERE expense_date >= DATE_SUB(CURDATE(),INTERVAL 6 MONTH) GROUP BY month_name, MONTH(expense_date) ORDER BY MONTH(expense_date)`);
    res.json({ ...counts[0], available_balance: Number(counts[0].fees_received)+Number(counts[0].other_income)-Number(counts[0].expenses), recentStudents, monthlyFees, monthlyExpenses });
  } catch (error) { next(error); }
});

app.get('/api/classes', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [rows] = await db.execute(`SELECT c.*, (SELECT COUNT(*) FROM students s WHERE s.class_id=c.id AND s.status='active') student_count
      FROM classes c
      WHERE c.active=TRUE
      ORDER BY
        CASE WHEN LOWER(c.name) LIKE '%year%' THEN 1 ELSE 0 END,
        CAST(c.name AS UNSIGNED),
        c.name`);
    res.json(rows);
  } catch (error) { next(error); }
});
app.post('/api/classes', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const { name, section } = req.body;
    const normalizedName=name?.trim();
    const normalizedSection=typeof section==='string'&&section.trim()?section.trim():null;
    if (!normalizedName) return res.status(400).json({ message: 'Class name is required' });
    if(normalizedName.length>100) return res.status(400).json({message:'Class name must be 100 characters or fewer'});
    if(normalizedSection&&normalizedSection.length>50) return res.status(400).json({message:'Section must be 50 characters or fewer'});
    const [existing]=await db.execute(
      `SELECT id FROM classes
       WHERE active=TRUE
         AND LOWER(TRIM(name))=LOWER(TRIM(?))
         AND ((section IS NULL AND ? IS NULL) OR LOWER(TRIM(section))=LOWER(TRIM(?)))
       LIMIT 1`,
      [normalizedName,normalizedSection,normalizedSection]
    );
    if(existing.length) return res.status(409).json({message:'A class with this name and section already exists'});
    const [result] = await db.execute('INSERT INTO classes(name,section) VALUES (?,?)', [normalizedName, normalizedSection]);
    res.status(201).json({ id: result.insertId, name:normalizedName, section:normalizedSection });
  } catch (error) { next(error); }
});
app.put('/api/classes/:id', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const normalizedName=typeof req.body.name==='string'?req.body.name.trim():'';
    const normalizedSection=typeof req.body.section==='string'&&req.body.section.trim()?req.body.section.trim():null;
    if(!normalizedName) return res.status(400).json({message:'Class name is required'});
    if(normalizedName.length>100) return res.status(400).json({message:'Class name must be 100 characters or fewer'});
    if(normalizedSection&&normalizedSection.length>50) return res.status(400).json({message:'Section must be 50 characters or fewer'});
    const [existing]=await db.execute(
      `SELECT id FROM classes
       WHERE active=TRUE AND id<>?
         AND LOWER(TRIM(name))=LOWER(TRIM(?))
         AND ((section IS NULL AND ? IS NULL) OR LOWER(TRIM(section))=LOWER(TRIM(?)))
       LIMIT 1`,
      [req.params.id,normalizedName,normalizedSection,normalizedSection]
    );
    if(existing.length) return res.status(409).json({message:'A class with this name and section already exists'});
    await db.execute('UPDATE classes SET name=?, section=? WHERE id=?', [normalizedName, normalizedSection, req.params.id]);
    res.json({ message: 'Class updated' });
  } catch (error) { next(error); }
});
app.delete('/api/classes/:id', authenticate, authorize('admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [classes] = await connection.execute('SELECT id FROM classes WHERE id=?',[req.params.id]);
    if (!classes.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Class not found' });
    }

    await connection.execute(`DELETE ss FROM student_subjects ss
      JOIN students s ON s.id=ss.student_id
      WHERE s.class_id=?`,[req.params.id]);
    await connection.execute('UPDATE students SET class_id=NULL WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM student_class_history WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM teacher_class_assignments WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM class_subjects WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM attendance WHERE class_id=?',[req.params.id]);

    const [assessmentIds] = await connection.execute('SELECT id FROM assessments WHERE class_id=?',[req.params.id]);
    for (const assessment of assessmentIds) {
      await connection.execute('DELETE FROM results WHERE assessment_id=?',[assessment.id]);
    }
    await connection.execute('DELETE FROM assessments WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM fee_structures WHERE class_id=?',[req.params.id]);
    await connection.execute('DELETE FROM classes WHERE id=?',[req.params.id]);
    await connection.commit();
    res.json({ message: 'Class permanently deleted' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/students', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    let sql = `SELECT s.*, c.name AS class_name,
      (SELECT JSON_ARRAYAGG(ss.subject_id) FROM student_subjects ss WHERE ss.student_id=s.id) AS subject_ids
      FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE 1=1`;
    const params = [];
    if (req.query.classId) { sql += ' AND s.class_id=?'; params.push(req.query.classId); }
    if (req.query.status) {
      if (!['active','inactive','completed'].includes(req.query.status)) return res.status(400).json({message:'Invalid student status filter'});
      sql += ' AND s.status=?';
      params.push(req.query.status);
    }
    if (req.query.search) { sql += ' AND (s.name LIKE ? OR s.roll_number LIKE ? OR s.registration_number LIKE ? OR s.father_name LIKE ? OR s.guardian_phone LIKE ? OR s.student_phone LIKE ? OR c.name LIKE ?)'; const q=`%${req.query.search}%`; params.push(q,q,q,q,q,q,q); }
    sql += ' ORDER BY s.serial_number LIMIT 500';
    const [rows] = await db.execute(sql, params);
    res.json(rows.map(row=>({
      ...row,
      subject_ids:Array.isArray(row.subject_ids)?row.subject_ids:
        typeof row.subject_ids==='string'?JSON.parse(row.subject_ids):[]
    })));
  } catch (error) { next(error); }
});
app.get('/api/students/:id/fee-status', authenticate, authorize('admin'), async (req,res,next)=>{
  try {
    const [students]=await db.execute('SELECT id,name,roll_number,monthly_fee FROM students WHERE id=?',[req.params.id]);
    if(!students.length) return res.status(404).json({message:'Student not found'});
    const [payments]=await db.execute(`SELECT amount,payment_date,month,payment_method,receipt_number
      FROM fee_payments WHERE student_id=? ORDER BY payment_date DESC,id DESC`,[req.params.id]);
    const totalPaid=payments.reduce((sum,payment)=>sum+Number(payment.amount),0);
    res.json({...students[0],paymentCount:payments.length,totalPaid,payments});
  } catch(error){next(error);}
});
app.post('/api/students/next-identifiers', authenticate, authorize('admin'), async (req, res, next) => {
  try {
    const [rows] = await db.execute(`SELECT COALESCE(MAX(CAST(serial_number AS UNSIGNED)),0)+1 AS next FROM students`);
    const next = String(rows[0].next).padStart(3,'0');
    res.json({ serial_number: next, roll_number: next, registration_number: next });
  } catch (error) { next(error); }
});
app.post('/api/students', authenticate, authorize('admin'), async (req, res, next) => {
  const s=req.body;
  const status=s.status||'active';
  if(!['active','inactive','completed'].includes(status)) return res.status(400).json({message:'Student status must be active, inactive, or completed'});
  const requestedSubjects=s.subject_ids??[];
  if(!Array.isArray(requestedSubjects)) return res.status(400).json({message:'Student subjects must be a list'});
  const subjectIds=[...new Set(requestedSubjects.map(Number))];
  if(subjectIds.some(id=>!Number.isInteger(id)||id<=0)) return res.status(400).json({message:'Select valid subjects'});
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    if(subjectIds.length){
      if(!s.class_id){
        await connection.rollback();
        return res.status(400).json({message:'Select a class before assigning subjects'});
      }
      const placeholders=subjectIds.map(()=>'?').join(',');
      const [availableSubjects]=await connection.execute(`SELECT subject_id FROM class_subjects WHERE class_id=? AND subject_id IN (${placeholders})`,[s.class_id,...subjectIds]);
      if(availableSubjects.length!==subjectIds.length){
        await connection.rollback();
        return res.status(400).json({message:'Every selected subject must be assigned to the selected class'});
      }
    }
    const [result] = await connection.execute(`INSERT INTO students(serial_number,roll_number,registration_number,name,father_name,guardian_phone,student_phone,date_of_birth,gender,class_id,admission_date,address,monthly_fee,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [s.serial_number,s.roll_number,s.registration_number,s.name,s.father_name,s.guardian_phone,s.student_phone,s.date_of_birth||null,s.gender,s.class_id||null,s.admission_date||null,s.address,s.monthly_fee||0,status]);
    if (s.class_id) await connection.execute('INSERT INTO student_class_history(student_id,class_id) VALUES (?,?)',[result.insertId,s.class_id]);
    for(const subjectId of subjectIds) await connection.execute('INSERT INTO student_subjects(student_id,subject_id) VALUES (?,?)',[result.insertId,subjectId]);
    await connection.commit();
    res.status(201).json({ id: result.insertId, message:'Student registered' });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});
app.put('/api/students/:id', authenticate, authorize('admin'), async (req, res, next) => {
  const connection=await db.getConnection();
  try {
    const s=req.body;
    const status=s.status||'active';
    if(!['active','inactive','completed'].includes(status)) return res.status(400).json({message:'Student status must be active, inactive, or completed'});
    const requestedSubjects=s.subject_ids??[];
    if(!Array.isArray(requestedSubjects)) return res.status(400).json({message:'Student subjects must be a list'});
    const subjectIds=[...new Set(requestedSubjects.map(Number))];
    if(subjectIds.some(id=>!Number.isInteger(id)||id<=0)) return res.status(400).json({message:'Select valid subjects'});
    await connection.beginTransaction();
    const [existing]=await connection.execute('SELECT id FROM students WHERE id=?',[req.params.id]);
    if(!existing.length){
      await connection.rollback();
      return res.status(404).json({message:'Student not found'});
    }
    if(subjectIds.length){
      if(!s.class_id){
        await connection.rollback();
        return res.status(400).json({message:'Select a class before assigning subjects'});
      }
      const placeholders=subjectIds.map(()=>'?').join(',');
      const [availableSubjects]=await connection.execute(`SELECT subject_id FROM class_subjects WHERE class_id=? AND subject_id IN (${placeholders})`,[s.class_id,...subjectIds]);
      if(availableSubjects.length!==subjectIds.length){
        await connection.rollback();
        return res.status(400).json({message:'Every selected subject must be assigned to the selected class'});
      }
    }
    await connection.execute(`UPDATE students SET serial_number=?,roll_number=?,registration_number=?,name=?,father_name=?,guardian_phone=?,student_phone=?,gender=?,class_id=?,admission_date=?,address=?,status=? WHERE id=?`,
      [s.serial_number,s.roll_number,s.registration_number,s.name,s.father_name,s.guardian_phone,s.student_phone,s.gender,s.class_id||null,s.admission_date||null,s.address,status,req.params.id]);
    if (s.class_id) await connection.execute('INSERT IGNORE INTO student_class_history(student_id,class_id) VALUES (?,?)',[req.params.id,s.class_id]);
    await connection.execute('DELETE FROM student_subjects WHERE student_id=?',[req.params.id]);
    for(const subjectId of subjectIds) await connection.execute('INSERT INTO student_subjects(student_id,subject_id) VALUES (?,?)',[req.params.id,subjectId]);
    await connection.commit();
    res.json({ message:'Student updated' });
  } catch (error) { await connection.rollback(); next(error); }
  finally { connection.release(); }
});
app.delete('/api/students/:id', authenticate, authorize('admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [students] = await connection.execute('SELECT id FROM students WHERE id=?',[req.params.id]);
    if (!students.length) {
      await connection.rollback();
      return res.status(404).json({ message: 'Student not found' });
    }

    const [references] = await connection.execute(
      `SELECT TABLE_NAME, COLUMN_NAME
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA=DATABASE()
         AND REFERENCED_TABLE_NAME='students'
         AND REFERENCED_COLUMN_NAME='id'`
    );
    for (const reference of references) {
      await connection.execute(
        `DELETE FROM \`${reference.TABLE_NAME}\` WHERE \`${reference.COLUMN_NAME}\`=?`,
        [req.params.id]
      );
    }
    await connection.execute('DELETE FROM students WHERE id=?',[req.params.id]);
    await connection.commit();
    res.json({ message: 'Student and linked data permanently deleted' });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

app.get('/api/subjects', authenticate, async (req,res,next)=>{
  try {
    const [rows]=await db.execute(`SELECT s.id,s.name,s.code,s.maximum_marks,
      GROUP_CONCAT(c.id ORDER BY c.id) AS class_ids,
      GROUP_CONCAT(CONCAT(c.name, IF(c.section IS NULL OR c.section='', '', CONCAT(' - ', c.section))) ORDER BY c.name SEPARATOR ', ') AS class_names
      FROM subjects s
      LEFT JOIN class_subjects cs ON cs.subject_id=s.id
      LEFT JOIN classes c ON c.id=cs.class_id AND c.active=TRUE
      WHERE s.active=TRUE
      GROUP BY s.id,s.name,s.code,s.maximum_marks
      ORDER BY s.name`);
    res.json(rows.map(row=>({...row,classIds:row.class_ids?row.class_ids.split(',').map(Number):[],classNames:row.class_names||''})));
  } catch(error){next(error);}
});
app.post('/api/subjects', authenticate, authorize('admin'), async (req,res,next)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():'';
  const requestedClassIds=req.body.classIds;
  if(!name||name.length>100) return res.status(400).json({message:'Subject name is required and must be 100 characters or fewer'});
  if(!Array.isArray(requestedClassIds)||!requestedClassIds.length) return res.status(400).json({message:'Select at least one class'});
  const classIds=[...new Set(requestedClassIds.map(Number))];
  if(classIds.length>100||classIds.some(id=>!Number.isInteger(id)||id<=0)) return res.status(400).json({message:'Select valid classes'});

  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const placeholders=classIds.map(()=>'?').join(',');
    const [classes]=await connection.execute(`SELECT id FROM classes WHERE active=TRUE AND id IN (${placeholders})`,classIds);
    if(classes.length!==classIds.length){
      await connection.rollback();
      return res.status(400).json({message:'One or more selected classes are unavailable'});
    }
    const [subject]=await connection.execute('INSERT INTO subjects(name,code,maximum_marks) VALUES (?,NULL,100)',[name]);
    for(const classId of classIds) await connection.execute('INSERT INTO class_subjects(class_id,subject_id) VALUES (?,?)',[classId,subject.insertId]);
    await connection.commit();
    res.status(201).json({id:subject.insertId,name,classIds});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});
app.put('/api/subjects/:id', authenticate, authorize('admin'), async (req,res,next)=>{
  const name=typeof req.body.name==='string'?req.body.name.trim():'';
  const requestedClassIds=req.body.classIds;
  if(!name||name.length>100) return res.status(400).json({message:'Subject name is required and must be 100 characters or fewer'});
  if(!Array.isArray(requestedClassIds)||!requestedClassIds.length) return res.status(400).json({message:'Select at least one class'});
  const classIds=[...new Set(requestedClassIds.map(Number))];
  if(classIds.length>100||classIds.some(id=>!Number.isInteger(id)||id<=0)) return res.status(400).json({message:'Select valid classes'});

  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [existing]=await connection.execute('SELECT id FROM subjects WHERE id=? AND active=TRUE FOR UPDATE',[req.params.id]);
    if(!existing.length){
      await connection.rollback();
      return res.status(404).json({message:'Active subject not found'});
    }
    const placeholders=classIds.map(()=>'?').join(',');
    const [classes]=await connection.execute(`SELECT id FROM classes WHERE active=TRUE AND id IN (${placeholders})`,classIds);
    if(classes.length!==classIds.length){
      await connection.rollback();
      return res.status(400).json({message:'One or more selected classes are unavailable'});
    }
    await connection.execute('UPDATE subjects SET name=? WHERE id=?',[name,req.params.id]);
    await connection.execute('DELETE FROM class_subjects WHERE subject_id=?',[req.params.id]);
    for(const classId of classIds) await connection.execute('INSERT INTO class_subjects(class_id,subject_id) VALUES (?,?)',[classId,req.params.id]);
    await connection.commit();
    res.json({message:'Subject updated'});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});
app.delete('/api/subjects/:id', authenticate, authorize('admin'), async (req,res,next)=>{
  try {
    const [result]=await db.execute('UPDATE subjects SET active=FALSE WHERE id=? AND active=TRUE',[req.params.id]);
    if(!result.affectedRows) return res.status(404).json({message:'Active subject not found'});
    res.json({message:'Subject deleted'});
  } catch(error){next(error);}
});

app.get('/api/teacher/assignments', authenticate, authorize('teacher'), async (req,res,next)=>{
  try {
    const [teachers]=await db.execute('SELECT id FROM teachers WHERE user_id=? AND active=TRUE',[req.user.id]);
    if(!teachers.length) return res.status(403).json({message:'Teacher account is unavailable'});
    const teacherId=teachers[0].id;
    const [classes]=await db.execute(`SELECT DISTINCT c.id,c.name,c.section,
      (SELECT COUNT(*) FROM students s WHERE s.class_id=c.id AND s.status='active') student_count
      FROM teacher_subject_assignments tsa
      JOIN class_subjects cs ON cs.subject_id=tsa.subject_id
      JOIN classes c ON c.id=cs.class_id
      WHERE tsa.teacher_id=? AND c.active=TRUE
      ORDER BY
        CASE WHEN LOWER(c.name) LIKE '%year%' THEN 1 ELSE 0 END,
        CAST(c.name AS UNSIGNED),
        c.name`,[teacherId]);
    const [subjects]=await db.execute(`SELECT s.id,s.name,
      GROUP_CONCAT(c.id ORDER BY c.id) AS class_ids
      FROM teacher_subject_assignments tsa
      JOIN subjects s ON s.id=tsa.subject_id
      LEFT JOIN class_subjects cs ON cs.subject_id=s.id
      LEFT JOIN classes c ON c.id=cs.class_id AND c.active=TRUE
      WHERE tsa.teacher_id=? AND s.active=TRUE GROUP BY s.id,s.name ORDER BY s.name`,[teacherId]);
    res.json({
      classes,
      subjects:subjects.map(subject=>({...subject,classIds:subject.class_ids?subject.class_ids.split(',').map(Number):[]}))
    });
  } catch(error){next(error);}
});

app.get('/api/teacher/profile', authenticate, authorize('teacher'), async (req,res,next)=>{
  try{
    const [rows]=await db.execute(`SELECT t.name,t.father_name,t.phone,t.email,t.address,t.active,u.username
      FROM teachers t JOIN users u ON u.id=t.user_id
      WHERE t.user_id=? AND t.active=TRUE AND u.active=TRUE LIMIT 1`,[req.user.id]);
    if(!rows.length) return res.status(404).json({message:'Teacher profile not found'});
    res.json(rows[0]);
  }catch(error){next(error);}
});

app.put('/api/teacher/profile', authenticate, authorize('teacher'), async (req,res,next)=>{
  const body=req.body||{};
  const name=typeof body.name==='string'?body.name.trim():'';
  const fatherName=typeof body.father_name==='string'?body.father_name.trim():'';
  const phone=typeof body.phone==='string'?body.phone.trim():'';
  const email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
  const address=typeof body.address==='string'?body.address.trim():'';
  if(!name||name.length>150) return res.status(400).json({message:'Name is required and must be 150 characters or fewer'});
  if(fatherName.length>150) return res.status(400).json({message:'Father name must be 150 characters or fewer'});
  if(phone.length>30) return res.status(400).json({message:'Phone must be 30 characters or fewer'});
  if(!email||email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({message:'Enter a valid email address'});
  if(address.length>1000) return res.status(400).json({message:'Address must be 1000 characters or fewer'});
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const [teachers]=await connection.execute(`SELECT t.id,u.username FROM teachers t JOIN users u ON u.id=t.user_id
      WHERE t.user_id=? AND t.active=TRUE AND u.active=TRUE LIMIT 1`,[req.user.id]);
    if(!teachers.length){
      await connection.rollback();
      return res.status(404).json({message:'Teacher profile not found'});
    }
    const [existingEmails]=await connection.execute('SELECT id FROM users WHERE LOWER(email)=? AND id<>? LIMIT 1',[email,req.user.id]);
    if(existingEmails.length){
      await connection.rollback();
      return res.status(409).json({message:'This email is already used by another account'});
    }
    await connection.execute('UPDATE teachers SET name=?,father_name=?,phone=?,email=?,address=? WHERE id=?',[name,fatherName||null,phone||null,email,address||null,teachers[0].id]);
    await connection.execute('UPDATE users SET full_name=?,email=?,phone=? WHERE id=?',[name,email,phone||null,req.user.id]);
    await connection.commit();
    res.json({message:'Profile updated successfully',profile:{name,father_name:fatherName,phone,email,address,active:true,username:teachers[0].username}});
  }catch(error){await connection.rollback();next(error);}finally{connection.release();}
});

app.get('/api/teachers', authenticate, authorize('admin'), async (req,res,next)=>{ try { const [rows]=await db.execute(`SELECT t.*,u.username,
  (SELECT JSON_ARRAYAGG(class_id) FROM (SELECT class_id FROM teacher_class_assignments WHERE teacher_id=t.id) ca) AS class_ids,
  (SELECT JSON_ARRAYAGG(subject_id) FROM (SELECT subject_id FROM teacher_subject_assignments WHERE teacher_id=t.id) sa) AS subject_ids
  FROM teachers t LEFT JOIN users u ON u.id=t.user_id ORDER BY t.name`);
  const parseIds=(value)=>{ if(Array.isArray(value)) return value; if(typeof value==='string'){try{return JSON.parse(value)||[];}catch{return []}} return []; };
  res.json(rows.map(r=>({...r,classIds:parseIds(r.class_ids),subjectIds:parseIds(r.subject_ids)}))); } catch(error){next(error);} });
app.post('/api/teachers', authenticate, authorize('admin'), async (req,res,next)=>{
  const t=req.body||{};
  if(!isValidAccountPassword(t.password)) return res.status(400).json({message:'Teacher password must be at least 12 characters and no more than 72 bytes'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [role]=await connection.execute("SELECT id FROM roles WHERE name='teacher'");
    const hash=await bcrypt.hash(t.password,12);
    const [u]=await connection.execute('INSERT INTO users(role_id,username,password_hash,full_name,email,phone) VALUES (?,?,?,?,?,?)',[role[0].id,t.username,hash,t.name,t.email,t.phone]);
    const [teacher]=await connection.execute('INSERT INTO teachers(user_id,name,father_name,phone,email,address) VALUES (?,?,?,?,?,?)',[u.insertId,t.name,t.father_name,t.phone,t.email,t.address]);
    for(const classId of t.classIds||[]) await connection.execute('INSERT IGNORE INTO teacher_class_assignments VALUES (?,?)',[teacher.insertId,classId]);
    for(const subjectId of t.subjectIds||[]) await connection.execute('INSERT IGNORE INTO teacher_subject_assignments VALUES (?,?)',[teacher.insertId,subjectId]);
    await connection.commit(); res.status(201).json({id:teacher.insertId,message:'Teacher created'});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});
app.put('/api/teachers/:id', authenticate, authorize('admin'), async (req,res,next)=>{
  const t=req.body||{};
  if(t.password&&!isValidAccountPassword(t.password)) return res.status(400).json({message:'New password must be at least 12 characters and no more than 72 bytes'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [teachers]=await connection.execute('SELECT user_id FROM teachers WHERE id=?',[req.params.id]);
    if(!teachers.length) return res.status(404).json({message:'Teacher not found'});
    await connection.execute('UPDATE teachers SET name=?,father_name=?,phone=?,email=?,address=?,active=? WHERE id=?',[t.name,t.father_name||null,t.phone||null,t.email||null,t.address||null,t.active===false?false:true,req.params.id]);
    if(teachers[0].user_id){
      if(t.password){
        await connection.execute('UPDATE users SET full_name=?,email=?,phone=?,password_hash=?,active=? WHERE id=?',[t.name,t.email||null,t.phone||null,await bcrypt.hash(t.password,12),t.active===false?false:true,teachers[0].user_id]);
      }else{
        await connection.execute('UPDATE users SET full_name=?,email=?,phone=?,active=? WHERE id=?',[t.name,t.email||null,t.phone||null,t.active===false?false:true,teachers[0].user_id]);
      }
    }
    await connection.execute('DELETE FROM teacher_class_assignments WHERE teacher_id=?',[req.params.id]);
    await connection.execute('DELETE FROM teacher_subject_assignments WHERE teacher_id=?',[req.params.id]);
    for(const classId of t.classIds||[]) await connection.execute('INSERT IGNORE INTO teacher_class_assignments VALUES (?,?)',[req.params.id,classId]);
    for(const subjectId of t.subjectIds||[]) await connection.execute('INSERT IGNORE INTO teacher_subject_assignments VALUES (?,?)',[req.params.id,subjectId]);
    await connection.commit();
    res.json({message:'Teacher updated'});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});
app.delete('/api/teachers/:id', authenticate, authorize('admin'), async (req,res,next)=>{
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [teachers]=await connection.execute('SELECT user_id FROM teachers WHERE id=?',[req.params.id]);
    if(!teachers.length){
      await connection.rollback();
      return res.status(404).json({message:'Teacher not found'});
    }
    await connection.execute('UPDATE teachers SET active=FALSE WHERE id=?',[req.params.id]);
    if(teachers[0].user_id) await connection.execute('UPDATE users SET active=FALSE WHERE id=?',[teachers[0].user_id]);
    await connection.commit();
    res.json({message:'Teacher account deleted'});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});

app.get('/api/attendance', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  try {
    if(!req.query.classId||!req.query.date) return res.status(400).json({message:'classId and date are required'});
    const classId=Number(req.query.classId);
    if(!Number.isInteger(classId)||classId<=0||!validReportDateRange(req.query.date,req.query.date)) return res.status(400).json({message:'Choose a valid class and date'});
    if(req.user.role==='teacher'&&!await teacherMayUseClass(db,req.user.id,classId)) return res.status(403).json({message:'You are not assigned to this class'});
    const [rows]=await db.execute(`SELECT s.id,s.roll_number,s.name,s.father_name,s.guardian_phone,a.status,
      DATE_FORMAT(a.marked_at,'%Y-%m-%d %h:%i %p') marked_at
      FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.class_id=s.class_id AND a.attendance_date=?
      WHERE s.class_id=? AND s.status='active' ORDER BY s.roll_number`,[req.query.date,classId]);
    res.json(rows);
  } catch(error){next(error);}
});
app.post('/api/attendance', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  const body=req.body||{};
  const classId=Number(body.classId);
  const records=Array.isArray(body.records)?body.records:[];
  if(!Number.isInteger(classId)||classId<=0||!validReportDateRange(body.date,body.date)) return res.status(400).json({message:'Choose a valid class and date'});
  if(!records.length||records.length>500) return res.status(400).json({message:'Provide between 1 and 500 attendance records'});
  const allowedStatuses=new Set(['present','absent','leave']);
  const normalizedRecords=records.map(record=>({studentId:Number(record?.student_id),status:record?.status}));
  if(normalizedRecords.some(record=>!Number.isInteger(record.studentId)||record.studentId<=0||!allowedStatuses.has(record.status))) return res.status(400).json({message:'Each record must include a valid student and attendance status'});
  const studentIds=normalizedRecords.map(record=>record.studentId);
  if(new Set(studentIds).size!==studentIds.length) return res.status(400).json({message:'A student can only appear once per attendance submission'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    if(req.user.role==='teacher'&&!await teacherMayUseClass(connection,req.user.id,classId)){
      await connection.rollback();
      return res.status(403).json({message:'You are not assigned to this class'});
    }
    const placeholders=studentIds.map(()=>'?').join(',');
    const [students]=await connection.execute(`SELECT id FROM students WHERE class_id=? AND status='active' AND id IN (${placeholders})`,[classId,...studentIds]);
    if(students.length!==studentIds.length){
      await connection.rollback();
      return res.status(400).json({message:'Every student must be active in the selected class'});
    }
    for(const record of normalizedRecords) await connection.execute(`INSERT INTO attendance(student_id,class_id,attendance_date,status,marked_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE class_id=VALUES(class_id),status=VALUES(status),marked_at=CURRENT_TIMESTAMP`,[record.studentId,classId,body.date,record.status]);
    const [savedRecords]=await connection.execute(`SELECT student_id,DATE_FORMAT(marked_at,'%Y-%m-%d %h:%i %p') marked_at
      FROM attendance WHERE class_id=? AND attendance_date=? AND student_id IN (${placeholders})`,[classId,body.date,...studentIds]);
    await connection.commit();
    res.json({message:'Attendance saved',records:savedRecords});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});

app.get('/api/assessments', authenticate, async (req,res,next)=>{
  try {
    const teacherFilter=req.user.role==='teacher'?`WHERE EXISTS (
      SELECT 1 FROM teachers t
      JOIN teacher_subject_assignments tsa ON tsa.teacher_id=t.id AND tsa.subject_id=a.subject_id
      JOIN class_subjects cs ON cs.class_id=a.class_id AND cs.subject_id=tsa.subject_id
      WHERE t.user_id=? AND t.active=TRUE
    )`:'';
    const params=req.user.role==='teacher'?[req.user.id]:[];
    const [rows]=await db.execute(`SELECT a.*,c.name class_name,s.name subject_name,
      (SELECT COUNT(*) FROM students st WHERE st.class_id=a.class_id AND st.status='active') active_student_count,
      (SELECT COUNT(*) FROM results r JOIN students st ON st.id=r.student_id
       WHERE r.assessment_id=a.id AND st.class_id=a.class_id AND st.status='active') entered_result_count
      FROM assessments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id
      ${teacherFilter} ORDER BY a.examination_date DESC,a.id DESC`,params);
    res.json(rows);
  } catch(error){next(error);}
});
app.post('/api/assessments', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  try {
    const name=typeof req.body.name==='string'?req.body.name.trim():'';
    const classId=Number(req.body.class_id);
    const subjectId=Number(req.body.subject_id);
    const totalMarks=Number(req.body.total_marks);
    if(!name||name.length>150||!Number.isInteger(classId)||classId<=0||!Number.isInteger(subjectId)||subjectId<=0||!Number.isFinite(totalMarks)||totalMarks<=0){
      return res.status(400).json({message:'Enter a valid assessment name, class, subject, and total marks'});
    }
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(db,req.user.id,classId,subjectId)){
      return res.status(403).json({message:'You can only create tests for your assigned classes and subjects'});
    }
    const [classes]=await db.execute('SELECT id FROM classes WHERE id=? AND active=TRUE',[classId]);
    const [subjects]=await db.execute('SELECT id FROM subjects WHERE id=? AND active=TRUE',[subjectId]);
    if(!classes.length||!subjects.length) return res.status(400).json({message:'Selected class or subject is unavailable'});
    const status=['draft','published'].includes(req.body.status)?req.body.status:'draft';
    const [r]=await db.execute('INSERT INTO assessments(name,class_id,subject_id,total_marks,examination_date,status,created_by) VALUES (?,?,?,?,?,?,?)',[name,classId,subjectId,totalMarks,req.body.examination_date||null,status,req.user.id]);
    res.status(201).json({id:r.insertId,message:'Assessment created'});
  } catch(error){next(error);}
});
app.put('/api/assessments/:id', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const assessmentId=Number(req.params.id);
    const name=typeof req.body.name==='string'?req.body.name.trim():'';
    const classId=Number(req.body.class_id);
    const subjectId=Number(req.body.subject_id);
    const totalMarks=Number(req.body.total_marks);
    if(!Number.isInteger(assessmentId)||assessmentId<=0||!name||name.length>150||!Number.isInteger(classId)||classId<=0||!Number.isInteger(subjectId)||subjectId<=0||!Number.isFinite(totalMarks)||totalMarks<=0){
      await connection.rollback();
      return res.status(400).json({message:'Enter a valid assessment name, class, subject, and total marks'});
    }
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(connection,req.user.id,classId,subjectId)){
      await connection.rollback();
      return res.status(403).json({message:'You can only edit tests for your assigned classes and subjects'});
    }
    const [existing]=await connection.execute('SELECT id FROM assessments WHERE id=?',[assessmentId]);
    if(!existing.length){
      await connection.rollback();
      return res.status(404).json({message:'Test not found'});
    }
    const [exceeding]=await connection.execute('SELECT id FROM results WHERE assessment_id=? AND obtained_marks>? LIMIT 1',[assessmentId,totalMarks]);
    if(exceeding.length){
      await connection.rollback();
      return res.status(400).json({message:'Total marks cannot be lower than an already saved result'});
    }
    const status=['draft','published'].includes(req.body.status)?req.body.status:'draft';
    await connection.execute('UPDATE assessments SET name=?,class_id=?,subject_id=?,total_marks=?,examination_date=?,status=? WHERE id=?',[name,classId,subjectId,totalMarks,req.body.examination_date||null,status,assessmentId]);
    await connection.commit();
    res.json({message:'Test updated'});
  }catch(error){await connection.rollback();next(error);}finally{connection.release();}
});
app.delete('/api/assessments/:id', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  const connection=await db.getConnection();
  try{
    await connection.beginTransaction();
    const assessmentId=Number(req.params.id);
    if(!Number.isInteger(assessmentId)||assessmentId<=0){
      await connection.rollback();
      return res.status(400).json({message:'Select a valid test'});
    }
    const [assessments]=await connection.execute('SELECT class_id,subject_id FROM assessments WHERE id=?',[assessmentId]);
    if(!assessments.length){
      await connection.rollback();
      return res.status(404).json({message:'Test not found'});
    }
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(connection,req.user.id,assessments[0].class_id,assessments[0].subject_id)){
      await connection.rollback();
      return res.status(403).json({message:'You are not assigned to this test'});
    }
    await connection.execute('DELETE FROM results WHERE assessment_id=?',[assessmentId]);
    await connection.execute('DELETE FROM assessments WHERE id=?',[assessmentId]);
    await connection.commit();
    res.json({message:'Test and saved marks permanently deleted'});
  }catch(error){await connection.rollback();next(error);}finally{connection.release();}
});
app.get('/api/results/:assessmentId', authenticate, async (req,res,next)=>{
  try {
    const [assessment]=await db.execute(`SELECT a.*,c.name class_name,s.name subject_name
      FROM assessments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id
      WHERE a.id=?`,[req.params.assessmentId]);
    if(!assessment.length) return res.status(404).json({message:'Assessment not found'});
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(db,req.user.id,assessment[0].class_id,assessment[0].subject_id)){
      return res.status(403).json({message:'You are not assigned to this assessment'});
    }
    const [students]=await db.execute(`SELECT s.id,s.roll_number,s.name,r.obtained_marks
      FROM students s LEFT JOIN results r ON r.student_id=s.id AND r.assessment_id=?
      WHERE s.class_id=? AND s.status='active' ORDER BY s.roll_number`,[req.params.assessmentId,assessment[0].class_id]);
    res.json({assessment:assessment[0],students});
  } catch(error){next(error);}
});
app.get('/api/results/:assessmentId/pdf', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  try{
    const assessmentId=Number(req.params.assessmentId);
    if(!Number.isInteger(assessmentId)||assessmentId<=0) return res.status(400).json({message:'Select a valid test'});
    const [assessments]=await db.execute(`SELECT a.id,a.name,a.subject_id,DATE_FORMAT(a.examination_date,'%Y-%m-%d') examination_date,a.total_marks,
      c.id class_id,c.name class_name,c.section,s.name subject_name
      FROM assessments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id
      WHERE a.id=?`,[assessmentId]);
    if(!assessments.length) return res.status(404).json({message:'Assessment not found'});
    const assessment=assessments[0];
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(db,req.user.id,assessment.class_id,assessment.subject_id)){
      return res.status(403).json({message:'You are not assigned to this assessment'});
    }
    const [students]=await db.execute(`SELECT s.roll_number,s.name,r.obtained_marks
      FROM students s LEFT JOIN results r ON r.student_id=s.id AND r.assessment_id=?
      WHERE s.class_id=? AND s.status='active' ORDER BY s.roll_number`,[assessmentId,assessment.class_id]);
    const [uploaders]=await db.execute(`SELECT t.name,t.phone,t.email,MAX(r.uploaded_at) latest_upload
      FROM results r
      JOIN teachers t ON t.user_id=r.uploaded_by
      JOIN teacher_subject_assignments tsa ON tsa.teacher_id=t.id AND tsa.subject_id=?
      JOIN class_subjects cs ON cs.class_id=? AND cs.subject_id=tsa.subject_id
      WHERE r.assessment_id=?
      GROUP BY t.id,t.name,t.phone,t.email
      ORDER BY latest_upload DESC,t.id
      LIMIT 1`,[assessment.subject_id,assessment.class_id,assessmentId]);
    const safeFilePart=value=>String(value).replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\s+/g,'_').replace(/_+/g,'_').replace(/^_+|_+$/g,'')||'unknown';
    sendAssessmentResultsPdf(res,{
      assessment,
      students,
      teacher:uploaders[0]||null,
      filename:`${safeFilePart(assessment.class_name)}_${safeFilePart(assessment.subject_name)}_${safeFilePart(assessment.name)}.pdf`
    });
  }catch(error){next(error);}
});
app.post('/api/results', authenticate, authorize('admin','teacher'), async (req,res,next)=>{
  const body=req.body||{};
  const assessmentId=Number(body.assessmentId);
  const results=Array.isArray(body.results)?body.results:[];
  if(!Number.isInteger(assessmentId)||assessmentId<=0) return res.status(400).json({message:'Select a valid test'});
  if(!results.length) return res.status(400).json({message:'Enter marks for at least one student'});
  const normalizedResults=results.map(row=>({studentId:Number(row?.student_id),rawMarks:row?.obtained_marks}));
  if(normalizedResults.some(row=>{
    const marks=row.rawMarks;
    return !Number.isInteger(row.studentId)||row.studentId<=0||marks===null||marks===''||typeof marks==='undefined'||!Number.isFinite(Number(marks))||Number(marks)<0;
  })) return res.status(400).json({message:'Each result must include a valid student and marks of zero or more'});
  const studentIds=normalizedResults.map(row=>row.studentId);
  if(new Set(studentIds).size!==studentIds.length) return res.status(400).json({message:'A student can only appear once per results submission'});
  const connection=await db.getConnection();
  try {
    await connection.beginTransaction();
    const [a]=await connection.execute('SELECT * FROM assessments WHERE id=?',[assessmentId]);
    if(!a.length){await connection.rollback();return res.status(404).json({message:'Assessment not found'});}
    if(req.user.role==='teacher'&&!await teacherMayUseAssessment(connection,req.user.id,a[0].class_id,a[0].subject_id)){
      await connection.rollback();
      return res.status(403).json({message:'You are not assigned to this assessment'});
    }
    if(req.user.role==='teacher'){
      const [[{studentCount}]] = await connection.query("SELECT COUNT(*) AS studentCount FROM students WHERE class_id=? AND status='active'",[a[0].class_id]);
      const [[{enteredCount}]] = await connection.query(`SELECT COUNT(*) AS enteredCount FROM results r
        JOIN students s ON s.id=r.student_id
        WHERE r.assessment_id=? AND s.class_id=? AND s.status='active'`,[assessmentId,a[0].class_id]);
      if(Number(studentCount)>0&&Number(enteredCount)>=Number(studentCount)){
        await connection.rollback();
        return res.status(403).json({message:'All student marks are complete. You can view the results but cannot edit them.'});
      }
    }
    for(const row of normalizedResults){
      const marks=Number(row.rawMarks);
      if(marks>Number(a[0].total_marks)){
        await connection.rollback();
        return res.status(400).json({message:`Marks must not exceed the test total for student ${row.studentId}`});
      }
      const [students]=await connection.execute("SELECT id FROM students WHERE id=? AND class_id=? AND status='active'",[row.studentId,a[0].class_id]);
      if(!students.length){
        await connection.rollback();
        return res.status(400).json({message:`Student ${row.studentId} is not active in this assessment's class`});
      }
      await connection.execute(`INSERT INTO results(assessment_id,student_id,obtained_marks,uploaded_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE obtained_marks=VALUES(obtained_marks),uploaded_by=VALUES(uploaded_by),uploaded_at=CURRENT_TIMESTAMP`,[assessmentId,row.studentId,marks,req.user.id]);
    }
    await connection.execute("UPDATE assessments SET status='published' WHERE id=?",[req.body.assessmentId]);
    await connection.commit(); res.json({message:'Results saved successfully'});
  } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});

app.get('/api/reports/pdf', authenticate, authorize('admin'), async (req,res,next)=>{
  try{
    const {type,classId,studentId,assessmentId,subjectId,subjectIds}=req.query;
    let title='';
    let subtitle='';
    let headers=[];
    let rows=[];
    let filename='';
    const rawSubjectIds=String(subjectIds||'').split(',').filter(Boolean).map(Number);
    const requestedSubjectIds=[...new Set(rawSubjectIds)];
    if((type==='class-attendance'||type==='student-attendance')&&(!requestedSubjectIds.length||requestedSubjectIds.length>100||rawSubjectIds.some(id=>!Number.isInteger(id)||id<=0))) return res.status(400).json({message:'Select valid subjects'});
    if(type==='class-attendance'){
      const id=Number(classId);
      if(!Number.isInteger(id)||id<=0) return res.status(400).json({message:'Select a class'});
      const [classes]=await db.execute('SELECT name,section FROM classes WHERE id=? AND active=TRUE',[id]);
      if(!classes.length) return res.status(404).json({message:'Class not found'});
      const [subjects]=await db.execute(`SELECT s.id,s.name FROM subjects s JOIN class_subjects cs ON cs.subject_id=s.id
        WHERE cs.class_id=? AND s.active=TRUE AND s.id IN (${requestedSubjectIds.map(()=>'?').join(',')}) ORDER BY s.name`,[id,...requestedSubjectIds]);
      if(subjects.length!==requestedSubjectIds.length) return res.status(400).json({message:'Select subjects assigned to the selected class'});
      const [records]=await db.execute(`SELECT s.roll_number,s.name,COUNT(a.id) marked_days,
        COALESCE(SUM(a.status='present'),0) present_count,
        COALESCE(SUM(a.status='absent'),0) absent_count,
        COALESCE(SUM(a.status='leave'),0) leave_count
        FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.class_id=s.class_id
        WHERE s.class_id=? AND s.status='active'
        GROUP BY s.id,s.roll_number,s.name ORDER BY s.roll_number`,[id]);
      title='Class Attendance Report';
      subtitle=`${classes[0].name}${classes[0].section?` - ${classes[0].section}`:''} | Subjects: ${subjects.map(subject=>subject.name).join(', ')} | Attendance is class-wide`;
      headers=['Roll No.','Student','Present','Absent','Leave','Attendance'];
      rows=records.map(record=>[record.roll_number,record.name,record.present_count,record.absent_count,record.leave_count,record.marked_days?`${(100*Number(record.present_count)/Number(record.marked_days)).toFixed(1)}%`:'—']);
      filename=`class-attendance-${id}.pdf`;
    }else if(type==='student-attendance'){
      const id=Number(studentId);
      if(!Number.isInteger(id)||id<=0) return res.status(400).json({message:'Select a student'});
      const [students]=await db.execute(`SELECT s.name,s.roll_number,s.class_id,c.name class_name FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?`,[id]);
      if(!students.length) return res.status(404).json({message:'Student not found'});
      if(!students[0].class_id) return res.status(400).json({message:'The student is not assigned to a class'});
      const [subjects]=await db.execute(`SELECT s.id,s.name FROM subjects s JOIN class_subjects cs ON cs.subject_id=s.id
        WHERE cs.class_id=? AND s.active=TRUE AND s.id IN (${requestedSubjectIds.map(()=>'?').join(',')}) ORDER BY s.name`,[students[0].class_id,...requestedSubjectIds]);
      if(subjects.length!==requestedSubjectIds.length) return res.status(400).json({message:"Select subjects assigned to the student's class"});
      const [records]=await db.execute(`SELECT DATE_FORMAT(attendance_date,'%Y-%m-%d') attendance_date,status FROM attendance WHERE student_id=? ORDER BY attendance_date`,[id]);
      title='Student Attendance Report';
      subtitle=`${students[0].name} (${students[0].roll_number})${students[0].class_name?` | ${students[0].class_name}`:''} | Subjects: ${subjects.map(subject=>subject.name).join(', ')} | Attendance is class-wide`;
      headers=['Date','Status'];
      rows=records.map(record=>[String(record.attendance_date).slice(0,10),record.status]);
      filename=`student-attendance-${id}.pdf`;
    }else if(type==='class-test'){
      const classNumber=Number(classId);
      const assessmentNumber=assessmentId?Number(assessmentId):null;
      if(!Number.isInteger(classNumber)||classNumber<=0||assessmentId&&(!Number.isInteger(assessmentNumber)||assessmentNumber<=0)) return res.status(400).json({message:'Select a class and a valid test'});
      const subjectNumber=subjectId?Number(subjectId):null;
      if(subjectId&&(!Number.isInteger(subjectNumber)||subjectNumber<=0)) return res.status(400).json({message:'Select a valid subject'});
      let selectedSubjectName='All subjects';
      const [classes]=await db.execute('SELECT name,section FROM classes WHERE id=? AND active=TRUE',[classNumber]);
      if(!classes.length) return res.status(404).json({message:'Class not found'});
      if(subjectNumber){
        const [subjects]=await db.execute(`SELECT s.id,s.name FROM subjects s JOIN class_subjects cs ON cs.subject_id=s.id
          WHERE cs.class_id=? AND s.id=? AND s.active=TRUE`,[classNumber,subjectNumber]);
        if(!subjects.length) return res.status(400).json({message:'Select a subject assigned to the selected class'});
        selectedSubjectName=subjects[0].name;
      }
      const subjectFilter=subjectNumber?' AND a.subject_id=?':'';
      title='Class Test Report';
      if(assessmentNumber){
        const assessmentParams=[assessmentNumber,classNumber];
        if(subjectNumber)assessmentParams.push(subjectNumber);
        const [assessments]=await db.execute(`SELECT a.name,DATE_FORMAT(a.examination_date,'%Y-%m-%d') examination_date,a.total_marks,c.name class_name,c.section,s.name subject_name
          FROM assessments a JOIN classes c ON c.id=a.class_id JOIN subjects s ON s.id=a.subject_id
          WHERE a.id=? AND a.class_id=?${subjectFilter}`,assessmentParams);
        if(!assessments.length) return res.status(404).json({message:'Test not found for the selected class and subject'});
        const [records]=await db.execute(`SELECT st.roll_number,st.name,r.obtained_marks
          FROM students st LEFT JOIN results r ON r.student_id=st.id AND r.assessment_id=?
          WHERE st.class_id=? AND st.status='active' ORDER BY st.roll_number`,[assessmentNumber,classNumber]);
        const assessment=assessments[0];
        subtitle=`${assessment.name} | ${assessment.subject_name} | ${assessment.class_name}${assessment.section?` - ${assessment.section}`:''}${assessment.examination_date?` | ${String(assessment.examination_date).slice(0,10)}`:''}`;
        headers=['Roll No.','Student','Marks Obtained','Total Marks','Percentage'];
        rows=records.map(record=>[record.roll_number,record.name,record.obtained_marks===null?'—':Number(record.obtained_marks),assessment.total_marks,record.obtained_marks===null?'—':`${(100*Number(record.obtained_marks)/Number(assessment.total_marks)).toFixed(1)}%`]);
        filename=`class-test-${assessmentNumber}.pdf`;
      }else{
        const allTestParams=[classNumber];
        if(subjectNumber)allTestParams.push(subjectNumber);
        const [records]=await db.execute(`SELECT st.roll_number,st.name,a.name test_name,s.name subject_name,a.total_marks,r.obtained_marks
          FROM assessments a JOIN subjects s ON s.id=a.subject_id
          JOIN students st ON st.class_id=a.class_id AND st.status='active'
          LEFT JOIN results r ON r.student_id=st.id AND r.assessment_id=a.id
          WHERE a.class_id=? AND a.status='published'${subjectFilter}
          ORDER BY s.name,a.examination_date DESC,a.id DESC,st.roll_number`,allTestParams);
        subtitle=`${classes[0].name}${classes[0].section?` - ${classes[0].section}`:''} | Subject: ${selectedSubjectName}`;
        headers=['Roll No.','Student','Test','Subject','Marks Obtained','Total Marks','Percentage'];
        rows=records.map(record=>[record.roll_number,record.name,record.test_name,record.subject_name,record.obtained_marks===null?'—':Number(record.obtained_marks),record.total_marks,record.obtained_marks===null?'—':`${(100*Number(record.obtained_marks)/Number(record.total_marks)).toFixed(1)}%`]);
        filename=`class-tests-${classNumber}${subjectNumber?`-subject-${subjectNumber}`:'-all-subjects'}.pdf`;
      }
    }else if(type==='student-test'){
      const id=Number(studentId);
      const assessmentNumber=assessmentId?Number(assessmentId):null;
      if(!Number.isInteger(id)||id<=0||assessmentId&&(!Number.isInteger(assessmentNumber)||assessmentNumber<=0)) return res.status(400).json({message:'Select a student and a valid test'});
      const subjectNumber=subjectId?Number(subjectId):null;
      if(subjectId&&(!Number.isInteger(subjectNumber)||subjectNumber<=0)) return res.status(400).json({message:'Select a valid subject'});
      const [students]=await db.execute('SELECT name,roll_number FROM students WHERE id=?',[id]);
      if(!students.length) return res.status(404).json({message:'Student not found'});
      const params=[id];
      let assessmentFilter='';
      if(assessmentNumber){assessmentFilter=' AND a.id=?';params.push(assessmentNumber);}
      if(subjectNumber){assessmentFilter+=' AND a.subject_id=?';params.push(subjectNumber);}
      const [records]=await db.execute(`SELECT a.name assessment_name,DATE_FORMAT(a.examination_date,'%Y-%m-%d') examination_date,a.total_marks,s.name subject_name,c.name class_name,r.obtained_marks
        FROM results r JOIN assessments a ON a.id=r.assessment_id JOIN subjects s ON s.id=a.subject_id JOIN classes c ON c.id=a.class_id
        WHERE r.student_id=?${assessmentFilter} ORDER BY a.examination_date DESC,a.id DESC`,params);
      title='Student Test Report';
      subtitle=`${students[0].name} (${students[0].roll_number})`;
      headers=['Test','Subject','Class','Date','Marks','Total','Percentage'];
      rows=records.map(record=>[record.assessment_name,record.subject_name,record.class_name,record.examination_date?String(record.examination_date).slice(0,10):'—',Number(record.obtained_marks),Number(record.total_marks),`${(100*Number(record.obtained_marks)/Number(record.total_marks)).toFixed(1)}%`]);
      filename=`student-tests-${id}.pdf`;
    }else{
      return res.status(400).json({message:'Select a supported report type'});
    }
    sendPdfReport(res,{title,subtitle,headers,rows,filename});
  }catch(error){next(error);}
});

app.get('/api/fees', authenticate, authorize('admin'), async (req,res,next)=>{
  try {
    const requestedMonth=typeof req.query.month==='string'?req.query.month:'';
    const billingMonth=/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)?requestedMonth:new Date().toISOString().slice(0,7);
    const [rows]=await db.execute(`SELECT s.id,s.name,s.father_name guardian_name,s.guardian_phone,s.roll_number,
      c.name class_name,s.monthly_fee,
      COALESCE(SUM(CASE WHEN p.payment_month=? THEN p.paid_amount ELSE 0 END),0) paid,
      DATE_FORMAT(DATE_ADD(MAX(CASE WHEN p.paid_amount>=s.monthly_fee THEN p.last_payment_date END),INTERVAL 1 MONTH),'%Y-%m-%d') next_due_date
      FROM students s
      LEFT JOIN classes c ON c.id=s.class_id
      LEFT JOIN (
        SELECT student_id,DATE_FORMAT(payment_date,'%Y-%m') payment_month,SUM(amount) paid_amount,MAX(payment_date) last_payment_date
        FROM fee_payments GROUP BY student_id,DATE_FORMAT(payment_date,'%Y-%m')
      ) p ON p.student_id=s.id
      WHERE s.status='active'
      GROUP BY s.id,s.name,s.father_name,s.guardian_phone,s.roll_number,c.name,s.monthly_fee
      ORDER BY s.roll_number`,[billingMonth]);
    res.json(rows.map(r=>({...r,pending:Math.max(0,Number(r.monthly_fee)-Number(r.paid))})));
  } catch(error){next(error);}
});
app.post('/api/fees/payments', authenticate, authorize('admin'), async (req,res,next)=>{
  try {
    const p=req.body;
    const studentId=Number(p.student_id);
    const amount=Number(p.amount);
    if(!Number.isInteger(studentId)||studentId<=0||!Number.isFinite(amount)||amount<=0) return res.status(400).json({message:'Select a student and enter a valid payment amount'});
    const [students]=await db.execute("SELECT id FROM students WHERE id=? AND status='active'",[studentId]);
    if(!students.length) return res.status(400).json({message:'Only active students can receive fee payments'});
    const [r]=await db.execute('INSERT INTO fee_payments(student_id,amount,payment_date,month,payment_method,receipt_number) VALUES (?,?,?,?,?,?)',[studentId,amount,p.payment_date,p.month,p.payment_method,p.receipt_number||`RC-${Date.now()}`]);
    res.status(201).json({id:r.insertId,message:'Payment recorded'});
  } catch(error){next(error);}
});

app.get('/api/expenses', authenticate, authorize('admin'), async (req,res,next)=>{ try { const [rows]=await db.execute('SELECT * FROM expenses ORDER BY expense_date DESC,id DESC'); res.json(rows); } catch(error){next(error);} });
app.post('/api/expenses', authenticate, authorize('admin'), async (req,res,next)=>{ try { const e=req.body; const [r]=await db.execute('INSERT INTO expenses(title,category,amount,expense_date,description,payment_method) VALUES (?,?,?,?,?,?)',[e.title,e.category,e.amount,e.expense_date,e.description,e.payment_method]); res.status(201).json({id:r.insertId,message:'Expense recorded'}); } catch(error){next(error);} });
app.get('/api/income', authenticate, authorize('admin'), async (req,res,next)=>{ try { const [rows]=await db.execute('SELECT * FROM other_income ORDER BY income_date DESC,id DESC'); res.json(rows); } catch(error){next(error);} });
app.post('/api/income', authenticate, authorize('admin'), async (req,res,next)=>{ try { const i=req.body; const [r]=await db.execute('INSERT INTO other_income(title,amount,income_date,source,description) VALUES (?,?,?,?,?)',[i.title,i.amount,i.income_date,i.source,i.description]); res.status(201).json({id:r.insertId,message:'Income recorded'}); } catch(error){next(error);} });

app.get('/api/settings', authenticate, authorize('admin'), async (req,res,next)=>{ try { const [rows]=await db.execute('SELECT setting_key,setting_value FROM system_settings'); res.json(Object.fromEntries(rows.map(r=>[r.setting_key,r.setting_value]))); } catch(error){next(error);} });
app.put('/api/settings', authenticate, authorize('admin'), async (req,res,next)=>{
  const connection=await db.getConnection();
  try { await connection.beginTransaction(); for(const [key,value] of Object.entries(req.body)) await connection.execute('INSERT INTO system_settings(setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',[key,String(value)]); await connection.commit(); res.json({message:'Settings saved'}); } catch(error){await connection.rollback();next(error);} finally{connection.release();}
});

app.use((error, req, res, next) => {
  console.error(error);
  if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ message:'Duplicate record or identifier' });
  if (error.message?.startsWith('Invalid marks')) return res.status(400).json({ message:error.message });
  res.status(500).json({ message:'An unexpected server error occurred' });
});

const port=Number(process.env.PORT||5000);
async function migrateClassConstraints() {
  try {
    const [indexes]=await db.execute('SHOW INDEX FROM classes');
    const indexNames=[...new Set(indexes.map(row=>row.Key_name))];
    for(const indexName of indexNames) {
      const indexColumns=indexes.filter(row=>row.Key_name===indexName).sort((a,b)=>a.Seq_in_index-b.Seq_in_index).map(row=>row.Column_name);
      if(indexColumns.length===1&&indexColumns[0]==='name') {
        await db.execute(`ALTER TABLE classes DROP INDEX \`${indexName}\``);
      }
    }
    const compositeExists=indexes.some(row=>row.Key_name==='uq_class_name_section');
    if(!compositeExists) {
      await db.execute('ALTER TABLE classes ADD UNIQUE KEY uq_class_name_section (name, section)');
    }
  } catch(error) {
    if(error.code==='ER_DUP_KEYNAME') return;
    console.error('Class constraint migration failed:', error.message);
  }
}

async function migrateStudentSubjects() {
  await db.execute(`CREATE TABLE IF NOT EXISTS student_subjects (
    student_id INT NOT NULL,
    subject_id INT NOT NULL,
    PRIMARY KEY (student_id, subject_id),
    FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE,
    FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
  )`);
}

async function migrateAttendanceMarkedAt() {
  const [columns]=await db.execute("SHOW COLUMNS FROM attendance LIKE 'marked_at'");
  if(!columns.length) await db.execute('ALTER TABLE attendance ADD COLUMN marked_at DATETIME NULL DEFAULT NULL');
}

Promise.all([migrateClassConstraints(),migrateStudentSubjects(),migrateAttendanceMarkedAt()]).then(()=>{
  app.listen(port,()=>console.log(`LMS Rising Star Academy API listening on port ${port}`));
}).catch(error=>{
  console.error('Database migration failed:',error);
  process.exit(1);
});
