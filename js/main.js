/* =====================================================================
   main.js — โค้ดของหน้าแรก "เกมทั้งหมด" (index.html)

   ลำดับการทำงาน:
     1) เปิดหน้าเว็บเสร็จ → เรียกฟังก์ชัน startPage()
     2) โหลดข้อมูลผู้ใช้ / Library / ดาว จาก Supabase (account.js)
     3) ถ้าล็อกอินอยู่ → โชว์ชื่อผู้ใช้ที่มุมขวาบน (common.js)
     4) สร้างการ์ดของทุกเกมใน GAMES (games-data.js) ใส่ในกล่อง #game-grid (cards.js)
     5) เตรียมช่องค้นหาเกมที่ส่วนหัว
   ===================================================================== */

// เริ่มทำงานเมื่อหน้าเว็บโหลดเสร็จ (สไลด์ Week 5: window.onload)
window.onload = startPage;

// async + await (สไลด์ Week 8): รอโหลดข้อมูลจากฐานข้อมูลให้เสร็จก่อน แล้วค่อยสร้างการ์ด
async function startPage() {
  await loadAccount();
  showUserInHeader();

  const grid = document.getElementById("game-grid");
  showGameCards(grid, GAMES, "ยังไม่มีเกม");

  setupSearch(grid);
}


/* ---------- ค้นหาเกม ----------
   การ์ดถูกสร้างไว้ครบทุกใบแล้ว ตอนค้นหาแค่ "ซ่อน" ใบที่ไม่ตรง (ไม่ต้องสร้างการ์ดใหม่)
   ค้นจาก: ชื่อเกม, คำอธิบาย, แนวเกม และชื่อผู้สร้าง */

function setupSearch(grid) {
  const input = document.getElementById("game-search");
  const form = input.closest("form");

  // ข้อความตอนค้นไม่เจอ (ซ่อนไว้ก่อน)
  const noResult = makeElement("p", "empty-message");
  noResult.hidden = true;
  grid.appendChild(noResult);

  // มาจากหน้าอื่นพร้อมคำค้น เช่น index.html?q=fish → ใส่คำค้นในช่องแล้วกรองเลย
  const params = new URLSearchParams(window.location.search);
  input.value = params.get("q") || "";
  filterCards(grid, input.value, noResult);

  // พิมพ์ทุกตัวอักษร → กรองใหม่ทันที (สไลด์ Week 7: event "input")
  input.addEventListener("input", function () {
    filterCards(grid, input.value, noResult);
    rememberSearch(input.value);
  });

  // อยู่หน้านี้อยู่แล้ว กด Enter ไม่ต้องโหลดหน้าใหม่
  form.addEventListener("submit", function (event) {
    event.preventDefault();
  });
}

// ซ่อนการ์ดที่ไม่ตรงกับคำค้น  (คำค้นว่าง = โชว์ทุกใบ)
function filterCards(grid, query, noResult) {
  const words = query.trim().toLowerCase();
  let shown = 0;

  for (const card of grid.querySelectorAll(".game-card")) {
    const game = findGame(Number(card.dataset.gameId));
    const text = [game.title, game.description, game.genre, game.author].join(" ").toLowerCase();
    const match = text.includes(words);  // "".includes ได้ true เสมอ → คำค้นว่างโชว์ทุกใบ

    card.hidden = !match;
    if (match) {
      shown = shown + 1;
    }
  }

  noResult.textContent = "ไม่พบเกมที่ตรงกับ \"" + query.trim() + "\"";
  noResult.hidden = shown > 0;
}

// จดคำค้นไว้ในแถบที่อยู่ (index.html?q=...) กดรีเฟรชแล้วผลค้นหายังอยู่
function rememberSearch(query) {
  const url = new URL(window.location.href);
  if (query.trim() === "") {
    url.searchParams.delete("q");
  } else {
    url.searchParams.set("q", query.trim());
  }
  history.replaceState(null, "", url);
}
