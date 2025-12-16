SeatingMaster — Hybrid (Public frontpage + Admin) — Node.js + MySQL

Quick start (local MySQL):
1. Ensure you have Node.js (16+) and MySQL 8.0 available.
2. Create database using the SQL in /sql/V001__baseline.sql or run the file in your MySQL client.
3. Install server dependencies:
   cd server
   npm install
4. Set environment variables (example):
   export DB_HOST=127.0.0.1
   export DB_PORT=3306
   export DB_USER=seating_user
   export DB_PASS=seating_pass
   export DB_NAME=seatingmaster
5. Start the server:
   npm start
6. Open http://localhost:3000 to view the public frontpage.
7. Admin pages are under /admin/*. Use the UI to create departments, semesters, rooms, upload students CSV, and generate seating plans.
8. Export a plan PDF: GET /api/plans/:id/export

Notes:
- The server uses Puppeteer to render PDFs. Install may download Chromium; allow network access.
- This project is structured for quick demo and aligns with your project spec. For production, add authentication, validation, and error handling.
