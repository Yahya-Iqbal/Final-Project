const express = require('express');
const router = express.Router();
const pool = require('./db');
const multer = require('multer');
const upload = multer();
const { parse } = require('csv-parse/sync');
const PDFDocument = require('pdfkit');

// Departments
router.get('/departments', async (req,res)=>{
  const [rows] = await pool.query('SELECT id, name FROM departments ORDER BY id');
  res.json(rows);
});
router.post('/departments', async (req,res)=>{
  const { name } = req.body;
  try{
    const [r] = await pool.query('INSERT INTO departments (name) VALUES (?)',[name]);
    res.json({id: r.insertId, name});
  }catch(e){ res.status(400).json({error: e.message}); }
});

// Semesters
router.get('/semesters', async (req,res)=>{
  const [rows] = await pool.query('SELECT id, department_id, title, code, exam_date FROM semesters ORDER BY id');
  res.json(rows);
});
router.post('/semesters', async (req,res)=>{
  const { department_id, title, code } = req.body;
  try{
    const [r] = await pool.query('INSERT INTO semesters (department_id, title, code) VALUES (?,?,?)',[department_id, title, code]);
    res.json({id: r.insertId, department_id, title, code});
  }catch(e){ res.status(400).json({error: e.message}); }
});

// Rooms
router.get('/rooms', async (req,res)=>{
  const [rows] = await pool.query('SELECT id, code, name, total_rows AS rows, cols, capacity FROM rooms ORDER BY id');
  res.json(rows);
});
router.post('/rooms', async (req,res)=>{
  const { code, name, rows: r, total_rows, cols: c, capacity } = req.body;
  const totalRows = total_rows || r;
  try{
    const [result] = await pool.query('INSERT INTO rooms (code, name, total_rows, cols, capacity) VALUES (?,?,?,?,?)',[code, name, totalRows, c, capacity]);
    res.json({id: result.insertId});
  }catch(e){ res.status(400).json({error:e.message});}
});

// Students
router.get('/students', async (req,res)=>{
  const [rows] = await pool.query('SELECT id, semester_id, roll_no, full_name FROM students ORDER BY id LIMIT 1000');
  res.json(rows);
});
router.post('/students', async (req,res)=>{
  const { roll_no, full_name, semester_id } = req.body;
  try{
    const [r] = await pool.query('INSERT INTO students (semester_id, roll_no, full_name) VALUES (?,?,?)',[semester_id, roll_no, full_name]);
    res.json({id: r.insertId});
  }catch(e){ res.status(400).json({error:e.message}); }
});

// CSV upload
router.post('/students/upload', upload.single('file'), async (req,res)=>{
  if(!req.file) return res.status(400).json({error:'file required'});
  const text = req.file.buffer.toString('utf8');
  let records;
  try{
    records = parse(text, {columns:true, skip_empty_lines:true});
  }catch(e){ return res.status(400).json({error: 'invalid csv'}) }
  const conn = await pool.getConnection();
  try{
    await conn.beginTransaction();
    for(const row of records){
      // expect roll_no, full_name, semester_code
      const semCode = row.semester_code || row.semester || 'UNKNOWN';
      // find semester
      let [sem] = await conn.query('SELECT id FROM semesters WHERE code=? LIMIT 1',[semCode]);
      if(sem.length===0){
        // create department if missing
        let [dep] = await conn.query('SELECT id FROM departments LIMIT 1');
        let depId;
        if(dep.length===0){
          const [dr] = await conn.query('INSERT INTO departments (name) VALUES (?)',['Computer Science']);
          depId = dr.insertId;
        } else depId = dep[0].id;
        const [sr] = await conn.query('INSERT INTO semesters (department_id, title, code) VALUES (?,?,?)',[depId, semCode, semCode]);
        sem = [{id: sr.insertId}];
      }
      const semester_id = sem[0].id;
      await conn.query('INSERT INTO students (semester_id, roll_no, full_name) VALUES (?,?,?)',[semester_id, row.roll_no, row.full_name]);
    }
    await conn.commit();
    res.json({added: records.length});
  }catch(e){
    await conn.rollback();
    res.status(500).json({error: e.message});
  }finally{
    conn.release();
  }
});

// Generate seating plan
router.post('/generate', async (req,res)=>{
  const { title='Plan', room_ids=[], semester_ids=[] } = req.body;
  if(!room_ids.length || !semester_ids.length) return res.status(400).json({error:'room_ids and semester_ids required'});
  const conn = await pool.getConnection();
  try{
    await conn.beginTransaction();
    // create plan
    const [pr] = await conn.query('INSERT INTO seating_plans (title, plan_date, status) VALUES (?,?,?)',[title, new Date(), 'generated']);
    const planId = pr.insertId;
    // fetch rooms
    const [rooms] = await conn.query('SELECT * FROM rooms WHERE id IN (?) ORDER BY id', [room_ids]);
    // fetch students with department info
    const [students] = await conn.query(
      `
        SELECT s.*, sem.department_id, sem.code AS semester_code
        FROM students s
        JOIN semesters sem ON sem.id = s.semester_id
        WHERE s.semester_id IN (?)
        ORDER BY sem.department_id, s.semester_id, s.roll_no
      `,
      [semester_ids]
    );
    if(students.length===0) { await conn.rollback(); return res.status(400).json({error:'no students'}); }
    // buckets by department (keeps semester data)
    const buckets = new Map();
    students.forEach(s => {
      const dep = s.department_id || 0;
      if(!buckets.has(dep)) buckets.set(dep, []);
      buckets.get(dep).push(s);
    });
    const inserts = [];
    const placedCount = { val: 0 };
    for(const room of rooms){
      const roomRows = room.total_rows || room.rows;
      // per-room grid to check adjacency
      const grid = Array.from({length: roomRows}, ()=> Array.from({length: room.cols}, ()=>null));

      const canPlace = (student, r, c) => {
        const neigh = [[-1,0],[1,0],[0,-1],[0,1]];
        for(const [dr,dc] of neigh){
          const nr = r+dr, nc = c+dc;
          if(grid[nr] && grid[nr][nc]){
            const n = grid[nr][nc];
            if(n.department_id === student.department_id) return false;
            if(n.semester_id === student.semester_id) return false;
          }
        }
        return true;
      };

      for(let r=0; r<roomRows; r++){
        for(let c=0; c<room.cols; c++){
          // order departments by remaining size
          const ordered = [...buckets.entries()].filter(([,arr])=>arr.length>0).sort((a,b)=>b[1].length - a[1].length);
          let chosen = null, depKey = null;
          for(const [dep, arr] of ordered){
            const cand = arr[0];
            if(canPlace(cand, r, c)){
              chosen = cand;
              depKey = dep;
              break;
            }
          }
          if(!chosen){
            // leave empty to maintain spacing rule
            continue;
          }
          // place
          buckets.get(depKey).shift();
          grid[r][c] = chosen;
          inserts.push([planId, room.id, r, c, chosen.id]);
          placedCount.val += 1;
        }
      }
    }
    // batch insert
    const chunkSize = 500;
    for(let i=0;i<inserts.length;i+=chunkSize){
      const chunk = inserts.slice(i,i+chunkSize);
      const placeholders = chunk.map(()=>'(?,?,?,?,?)').join(',');
      const flat = chunk.flat();
      await conn.query('INSERT INTO allocated_seats (plan_id, room_id, seat_row, seat_col, student_id) VALUES '+placeholders, flat);
    }
    await conn.commit();
    res.json({plan_id: planId, placed: placedCount.val});
  }catch(e){
    await conn.rollback();
    res.status(500).json({error: e.message});
  }finally{
    conn.release();
  }
});

// Export plan PDF (PDFKit, no headless browser dependency)
router.get('/plans/:id/export', async (req,res)=>{
  const planId = parseInt(req.params.id);
  const conn = await pool.getConnection();
  try{
    const [rows] = await conn.query(`
      SELECT a.*,
             r.code as room_code,
             r.name as room_name,
             r.total_rows as room_rows,
             r.cols as room_cols,
             s.roll_no,
             s.full_name,
             sem.code as semester_code
      FROM allocated_seats a
      JOIN rooms r ON r.id = a.room_id
      LEFT JOIN students s ON s.id = a.student_id
      LEFT JOIN semesters sem ON sem.id = s.semester_id
      WHERE a.plan_id = ?
      ORDER BY a.room_id, a.seat_row, a.seat_col
    `, [planId]);

    if(!rows.length){
      res.status(404).json({error:'No seats for this plan'});
      return;
    }

    // group by room
    const roomList = [];
    const roomMap = new Map();
    for(const r of rows){
      if(!roomMap.has(r.room_id)){
        const roomEntry = {
          room_id: r.room_id,
          code: r.room_code,
          name: r.room_name,
          rows: r.room_rows,
          cols: r.room_cols,
          seats: []
        };
        roomMap.set(r.room_id, roomEntry);
        roomList.push(roomEntry);
      }
      roomMap.get(r.room_id).seats.push({
        row: r.seat_row,
        col: r.seat_col,
        roll_no: r.roll_no,
        name: r.full_name,
        semester: r.semester_code
      });
    }

    res.setHeader('Content-Type','application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="plan_${planId}.pdf"`);

    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(res);

    const title = 'SeatingMaster - Seating Plan';
    doc.fontSize(18).text(title, { align: 'center' });
    doc.moveDown(0.3);
    doc.fontSize(12).text(`Plan ID: ${planId}`, { align: 'center' });
    doc.moveDown(0.6);

    roomList.forEach((room, idx) => {
      if(idx > 0) doc.addPage();

      const grid = Array.from({length: room.rows}, ()=> Array.from({length: room.cols}, ()=>null));
      room.seats.forEach(s => {
        if(grid[s.row] && grid[s.row][s.col] === null){
          grid[s.row][s.col] = s;
        }
      });

      doc.fontSize(14).text(`${room.code} - ${room.name || 'Room'}`);
      doc.fontSize(11).fillColor('#444').text(`Rows: ${room.rows}  Cols: ${room.cols}`);
      doc.fillColor('#000');
      doc.moveDown(0.4);

      const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
      const cellWidth = Math.max(70, Math.min(120, usableWidth / room.cols));
      const cellHeight = 70;
      const startX = doc.page.margins.left;
      let y = doc.y;

      for(let r=0; r<room.rows; r++){
        for(let c=0; c<room.cols; c++){
          const x = startX + c * cellWidth;
          const seat = grid[r][c];
          doc
            .rect(x, y, cellWidth, cellHeight)
            .stroke();
          doc.fontSize(8).text(`R${r+1}-C${c+1}`, x+4, y+4, { width: cellWidth-8 });
          if(seat && seat.roll_no){
            const body = `${seat.roll_no}\n${seat.name||''}\n${seat.semester||''}`;
            doc.fontSize(10).text(body, x+4, y+16, { width: cellWidth-8 });
          } else {
            doc.fontSize(10).fillColor('#777').text('Empty', x+4, y+20, { width: cellWidth-8 });
            doc.fillColor('#000');
          }
        }
        y += cellHeight;
        // new page if needed
        if(y + cellHeight > doc.page.height - doc.page.margins.bottom){
          doc.addPage();
          y = doc.y;
        }
      }
    });

    doc.end();
  }catch(e){
    res.status(500).json({error: e.message});
  }finally{
    conn.release();
  }
});

module.exports = router;
