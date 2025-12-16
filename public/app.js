// Simple demo seating logic (client-only)
const sampleSemesters = [
  {code:'BS-CS-1', color:'#eab308'},
  {code:'BS-CS-2', color:'#60a5fa'},
  {code:'BS-CS-3', color:'#f472b6'},
  {code:'BS-CS-4', color:'#34d399'}
];

function makeDemoStudents(count){
  const groups = sampleSemesters.map(s=>[]);
  for(let i=0;i<count;i++){
    const g = i % groups.length;
    groups[g].push({id:1000+i, name:`Student ${i+1}`, semester: sampleSemesters[g].code});
  }
  return groups;
}

function renderLegend(){
  const legend = document.getElementById('legend');
  legend.innerHTML = '';
  sampleSemesters.forEach(s=>{
    const item = document.createElement('div');item.className='semester-dot';
    const dot = document.createElement('span');dot.className='dot';dot.style.background = s.color;dot.style.border='2px solid rgba(255,255,255,0.08)';
    const label = document.createElement('div');label.textContent=s.code;label.style.fontSize='13px';label.style.color='rgba(255,255,255,0.75)';
    item.appendChild(dot);item.appendChild(label);legend.appendChild(item);
  });
}

function generateGrid(rows,cols,groups){
  const canvas = document.getElementById('canvas');
  canvas.innerHTML='';
  const grid = document.createElement('div');
  grid.className='grid';
  grid.style.gridTemplateColumns = `repeat(${cols}, auto)`;

  const seats = [];
  const total = rows*cols;
  const pointers = groups.map(_=>0);
  const order = [];
  for(let i=0;i<total;i++){
    const groupIndex = i % groups.length;
    const g = groups[groupIndex];
    const student = g[pointers[groupIndex] % g.length];
    pointers[groupIndex]++;
    order.push({student, groupIndex});
  }

  let idx = 0;
  for(let r=0;r<rows;r++){
    for(let c=0;c<cols;c++){
      const cell = document.createElement('div');cell.className='seat';
      const entry = order[idx] || {student:{id:0,name:'Empty',semester:'-'}};
      cell.dataset.row = r;cell.dataset.col = c;cell.dataset.sem = entry.student.semester;
      const sem = sampleSemesters.find(s=>s.code===entry.student.semester);
      if(entry.student.id){
        cell.innerHTML = `<div style="font-size:10px;color:rgba(0,0,0,0.6);position:absolute;top:6px;left:6px;background:rgba(255,255,255,0.88);padding:2px 6px;border-radius:6px;font-weight:700">${entry.student.id}</div>`;
        const name = document.createElement('div');name.style.fontSize='11px';name.textContent = entry.student.name.replace('Student ','S');
        cell.appendChild(name);
        cell.style.background = `linear-gradient(90deg, ${sem.color}, #ffffff 120%)`;
      } else {
        cell.classList.add('meta');cell.textContent='—';
        cell.style.background='transparent';
        cell.style.color='var(--muted)';
        cell.style.border='1px dashed rgba(255,255,255,0.04)';
      }

      grid.appendChild(cell);
      seats.push(cell);
      idx++;
    }
  }
  canvas.appendChild(grid);

  seats.forEach(s=>{
    s.addEventListener('mouseenter', ()=>{
      const r=s.dataset.row,c=s.dataset.col,sem=s.dataset.sem;
      s.title = `Row ${r} • Col ${c} • ${sem}`;
    });
  });

  return seats;
}

function validateAdjacency(){
  const seats = Array.from(document.querySelectorAll('.seat'));
  const map = {};
  seats.forEach(s=>{map[`${s.dataset.row}_${s.dataset.col}`]=s; s.classList.remove('violation');});
  const neighbors = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
  seats.forEach(s=>{
    const r=+s.dataset.row,c=+s.dataset.col,sem=s.dataset.sem;
    if(!sem || sem==='-') return;
    for(const [dr,dc] of neighbors){
      const key = `${r+dr}_${c+dc}`;
      const other = map[key];
      if(other && other.dataset.sem === sem){
        s.classList.add('violation');other.classList.add('violation');
      }
    }
  });
}

document.getElementById('demo-generate').addEventListener('click', ()=>{
  renderLegend();
  const rows = parseInt(document.getElementById('rows').value,10)||6;
  const cols = parseInt(document.getElementById('cols').value,10)||10;
  const groups = makeDemoStudents( Math.min( rows*cols, 120 ) );
  generateGrid(rows,cols,groups);
});

document.getElementById('validate').addEventListener('click', ()=>{ validateAdjacency(); });
document.getElementById('reset').addEventListener('click', ()=>{ document.getElementById('canvas').innerHTML = '<div style="color:rgba(255,255,255,0.7);padding:12px;border-radius:8px;background:transparent;">Click "Try Live Demo" to populate the room. Press "Validate" to check adjacency.</div>'; document.getElementById('legend').innerHTML=''; });

document.getElementById('download-pdf').addEventListener('click', ()=>{
  window.print();
});

renderLegend();
