/* =====================================================================
   play-stats.js — เวลาเล่น, คะแนน และกระดานอันดับ (ใช้ในหน้า play.html)

   ตารางและฟังก์ชันในฐานข้อมูล สร้างด้วย supabase/game-page.sql

   เวลาเล่น (ทุกเกม, ต้องล็อกอิน):
     นับเฉพาะตอนที่หน้านี้อยู่บนจอ และผู้เล่นกำลังใช้หน้านี้อยู่
     (สลับแท็บ / ย่อหน้าต่าง / ไปคลิกโปรแกรมอื่น = หยุดนับ)
     ทุก 1 นาที และตอนออกจากหน้า ส่งไปบวกในฐานข้อมูลด้วยฟังก์ชัน add_play_time

   คะแนน (เฉพาะเกมที่มีช่อง score ใน js/games-data.js):
     ตอนจบรอบ ตัวเกม (ที่อยู่ใน <iframe>) ต้องส่งคะแนนมาบอกหน้านี้ด้วยคำสั่ง

       window.parent.postMessage({ type: "ssyba-score", score: 120 }, location.origin);

     หน้านี้ส่งต่อให้ฟังก์ชัน submit_score ในฐานข้อมูล ซึ่งเก็บไว้เฉพาะคะแนนที่ดีที่สุดของแต่ละคน
     Sea Farm มีระบบคะแนนของตัวเองอยู่แล้ว → หน้านี้แค่อ่านอันดับจาก sea_farm_leaderboard มาโชว์

   เกมที่ไม่มีช่อง score → บันทึกและโชว์อันดับแค่เวลาเล่นอย่างเดียว
   ===================================================================== */

const BOARD_SIZE = 10;     // กระดานอันดับโชว์กี่คน
const SAVE_EVERY = 60;     // ส่งเวลาเล่นไปบันทึกทุกกี่วินาที

let statsGame = null;      // เกมที่กำลังเล่น
let savedSeconds = 0;      // เวลาเล่นรวมของเราที่บันทึกในฐานข้อมูลแล้ว
let unsavedSeconds = 0;    // เวลาเล่นที่นับได้ แต่ยังไม่ได้ส่งไปบันทึก
let lastTick = 0;          // เวลาตอนนับครั้งก่อน (มิลลิวินาที)
let accessToken = null;    // บัตรผ่านของผู้ใช้ ไว้ส่งเวลาเล่นตอนปิดหน้า
let myBestScore = null;    // คะแนนดีที่สุดของเรา (ยังไม่มี = null)
let lastScoreText = "";    // ข้อความผลการส่งคะแนนรอบล่าสุด
let playTimeReady = true;  // false = ฐานข้อมูลยังไม่มีฟังก์ชัน add_play_time → หยุดส่ง


/* ---------- 0) เริ่มนับเวลาเล่น และรอรับคะแนนจากเกม ---------- */

// play.js เรียกตอนเกมเริ่มโหลดในกรอบแล้ว
function setupPlayStats(game) {
  statsGame = game;

  // รอรับคะแนนจากเกม (ยังไม่ล็อกอินก็รับ เพื่อบอกว่าต้องล็อกอินก่อนถึงจะบันทึกได้)
  window.addEventListener("message", handleGameMessage);

  if (getCurrentUser() === null || db === null) {
    showMyStats();
    return;
  }

  // จำบัตรผ่าน (access token) ล่าสุดไว้ Supabase ต่ออายุให้เองเรื่อย ๆ และแจ้งผ่านฟังก์ชันนี้
  db.auth.onAuthStateChange(function (event, session) {
    accessToken = session ? session.access_token : null;
  });

  lastTick = Date.now();
  setInterval(countPlayTime, 1000);           // นับทุก 1 วินาที
  setInterval(savePlayTime, SAVE_EVERY * 1000);

  // สลับไปแท็บอื่น / ปิดหน้า → รีบส่งเวลาที่ค้างอยู่
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") {
      savePlayTimeBeforeLeaving();
    }
  });
  window.addEventListener("pagehide", savePlayTimeBeforeLeaving);
  showMyStats();
}


/* ---------- 1) เวลาเล่น ---------- */

function countPlayTime() {
  const now = Date.now();
  // นับเพิ่มไม่เกิน 2 วินาทีต่อครั้ง กันคอมพักเครื่องไปนาน ๆ แล้วตื่นมานับรวดเดียว
  const passed = Math.min((now - lastTick) / 1000, 2);
  lastTick = now;

  // หน้าอยู่บนจอ และผู้เล่นอยู่ในหน้านี้ (รวมตอนคลิกอยู่ในกรอบเกม)
  if (document.visibilityState === "visible" && document.hasFocus()) {
    unsavedSeconds = unsavedSeconds + passed;
    showMyStats();
  }
}

// ส่งเวลาที่ค้างไว้ไปบวกในฐานข้อมูล
async function savePlayTime() {
  const seconds = Math.min(Math.floor(unsavedSeconds), 300); // ฐานข้อมูลรับครั้งละไม่เกิน 300 วินาที
  if (seconds < 1 || !playTimeReady) {
    return;
  }
  unsavedSeconds = unsavedSeconds - seconds;

  const result = await db.rpc("add_play_time", { p_game_id: statsGame.id, p_seconds: seconds });
  if (result.error) {
    unsavedSeconds = unsavedSeconds + seconds; // ส่งไม่ผ่าน → เก็บไว้ส่งรอบหน้า
    if (isMissingSetup(result.error)) {
      playTimeReady = false;
    }
    console.error("บันทึกเวลาเล่นไม่ได้:", result.error);
    return;
  }

  savedSeconds = result.data; // ฐานข้อมูลตอบเวลาเล่นรวมล่าสุดกลับมา
  showMyStats();
  loadTimeBoard();            // อัปเดตกระดานอันดับเวลาเล่น
}

// ตอนปิดหน้า: ใช้ fetch แบบ keepalive = เบราว์เซอร์ส่งให้จนเสร็จ แม้หน้าปิดไปแล้ว
// (db.rpc ปกติอาจโดนยกเลิกกลางทางเมื่อปิดหน้า)
function savePlayTimeBeforeLeaving() {
  const seconds = Math.min(Math.floor(unsavedSeconds), 300);
  if (seconds < 1 || accessToken === null || !playTimeReady) {
    return;
  }
  unsavedSeconds = unsavedSeconds - seconds;
  savedSeconds = savedSeconds + seconds;

  // ส่งตรงไปที่ API ของ Supabase: POST /rest/v1/rpc/add_play_time
  fetch(SUPABASE_URL + "/rest/v1/rpc/add_play_time", {
    method: "POST",
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      "apikey": SUPABASE_KEY,
      "Authorization": "Bearer " + accessToken
    },
    body: JSON.stringify({ p_game_id: statsGame.id, p_seconds: seconds })
  }).catch(function (error) {
    console.error("บันทึกเวลาเล่นตอนปิดหน้าไม่ได้:", error);
  });
}

// วินาที → ข้อความ เช่น 3900 → "1 ชม. 5 นาที"
function formatPlayTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) {
    return "ไม่ถึง 1 นาที";
  }
  const hours = Math.floor(minutes / 60);
  if (hours === 0) {
    return minutes + " นาที";
  }
  return hours + " ชม. " + (minutes % 60) + " นาที";
}

// แบบสั้นสำหรับกระดานอันดับ เช่น 3900 → "1.1 ชม.", 600 → "10 นาที"
function formatShortTime(seconds) {
  if (seconds < 3600) {
    return Math.max(1, Math.floor(seconds / 60)) + " นาที";
  }
  return (Math.floor(seconds / 360) / 10) + " ชม."; // ปัดลงเหลือทศนิยม 1 ตำแหน่ง
}


/* ---------- 2) คะแนน ---------- */

// ทำงานเมื่อมีข้อความส่งมาที่หน้านี้ (postMessage)
async function handleGameMessage(event) {
  const frame = document.getElementById("game-iframe");

  // รับเฉพาะข้อความจากเกมในกรอบของเรา ที่อยู่เว็บเดียวกัน (กันเว็บอื่นส่งคะแนนปลอม)
  if (event.origin !== window.location.origin || event.source !== frame.contentWindow) {
    return;
  }
  const message = event.data;
  if (message === null || typeof message !== "object" || message.type !== "ssyba-score") {
    return;
  }
  // เกมไม่มีคะแนน หรือเป็น Sea Farm ที่เก็บคะแนนเอง → ไม่ต้องทำอะไร
  if (!statsGame.score || statsGame.score.source) {
    return;
  }

  const score = Number(message.score);
  if (!Number.isSafeInteger(score) || score < 0) {
    return;
  }
  const scoreText = formatScore(score);

  if (getCurrentUser() === null) {
    lastScoreText = "รอบนี้ได้ " + scoreText + " · เข้าสู่ระบบเพื่อบันทึกคะแนน";
    showMyStats();
    return;
  }

  const result = await db.rpc("submit_score", { p_game_id: statsGame.id, p_score: score });
  if (result.error) {
    lastScoreText = "รอบนี้ได้ " + scoreText + " · บันทึกไม่ได้: " +
      (isMissingSetup(result.error) ? "ยังไม่ได้รัน supabase/game-page.sql" : translateError(result.error));
    showMyStats();
    return;
  }

  const isNewBest = myBestScore === null || result.data !== myBestScore;
  myBestScore = result.data; // ฐานข้อมูลตอบคะแนนดีที่สุดกลับมา
  lastScoreText = "รอบนี้ได้ " + scoreText + (isNewBest ? " · สถิติใหม่ของคุณ!" : "");
  showMyStats();
  loadScoreBoard();
}

// คะแนน + หน่วย เช่น 1500 → "1,500 แต้ม"
function formatScore(score) {
  return Number(score).toLocaleString("th-TH") + " " + statsGame.score.unit;
}


/* ---------- 3) กระดานอันดับ ---------- */

// play.js เรียกตอนเปิดหน้า (ยังไม่ล็อกอินก็ดูอันดับได้)
function loadBoards(game) {
  statsGame = game;

  if (game.score) {
    document.getElementById("score-column").hidden = false;
    // หัวคอลัมน์บอกหน่วยด้วย เช่น "คะแนน (แต้ม)"
    document.querySelector("#score-column .board-col-title").textContent = "คะแนน (" + game.score.unit + ")";
    if (game.score.note) {
      const note = document.getElementById("score-note");
      note.textContent = game.score.note;
      note.hidden = false;
    }
  } else {
    // เกมไม่มีคะแนน → กระดานมีแค่คอลัมน์เวลาเล่น
    document.getElementById("board-columns").classList.add("single");
  }

  if (db === null) {
    showBoardMessage("time-board", NOT_READY_MESSAGE);
    showBoardMessage("score-board", NOT_READY_MESSAGE);
    return;
  }

  loadTimeBoard();
  loadMyPlayTime();
  if (game.score) {
    loadScoreBoard();
  }
}

// อันดับเวลาเล่น: 10 คนที่เล่นนานที่สุด
async function loadTimeBoard() {
  // เทียบกับ SQL: SELECT ... FROM game_play_time WHERE game_id = ? ORDER BY seconds DESC LIMIT 10
  const result = await db
    .from("game_play_time")
    .select("user_id, seconds, profiles(username)")
    .eq("game_id", statsGame.id)
    .gte("seconds", 60)                          // เล่นไม่ถึง 1 นาที ยังไม่ขึ้นกระดาน
    .order("seconds", { ascending: false })
    .limit(BOARD_SIZE);

  if (result.error) {
    showBoardMessage("time-board", boardErrorText(result.error));
    return;
  }

  const rows = [];
  for (const row of result.data) {
    rows.push({ name: getProfileName(row), value: formatShortTime(row.seconds), isMe: isMe(row.user_id) });
  }
  showBoard("time-board", rows, "ยังไม่มีใครเล่นครบ 1 นาที");
}

// เวลาเล่นรวมของเราเอง (อาจไม่ติด 10 อันดับ จึงดึงแยก)
async function loadMyPlayTime() {
  const me = getCurrentUser();
  if (me === null) {
    return;
  }
  const result = await db
    .from("game_play_time")
    .select("seconds")
    .eq("game_id", statsGame.id)
    .eq("user_id", me.id)
    .maybeSingle();

  if (!result.error && result.data !== null) {
    savedSeconds = result.data.seconds;
    showMyStats();
  }
}

// อันดับคะแนน
async function loadScoreBoard() {
  const rows = [];

  if (statsGame.score.source === "sea-farm") {
    // Sea Farm: อ่านจากระบบคะแนนของ Sea Farm เอง (เรียงตามเบี้ยสูงสุด) ไม่ได้แก้อะไรในระบบนั้น
    const result = await db.rpc("sea_farm_leaderboard", { p_order: "balance" });
    if (result.error) {
      showBoardMessage("score-board", boardErrorText(result.error));
      return;
    }
    for (const row of result.data.slice(0, BOARD_SIZE)) {
      rows.push({ name: row.player_name, value: Number(row.best_balance).toLocaleString("th-TH"), isMe: row.is_me });
    }
    for (const row of result.data) {
      if (row.is_me) {
        myBestScore = row.best_balance;
      }
    }
  } else {
    // เกมอื่น: ตาราง game_scores (คะแนนเท่ากัน ใครทำได้ก่อนอยู่บน)
    const lowerIsBetter = statsGame.score.lowerIsBetter === true;
    const result = await db
      .from("game_scores")
      .select("user_id, best_score, profiles(username)")
      .eq("game_id", statsGame.id)
      .order("best_score", { ascending: lowerIsBetter })
      .order("updated_at", { ascending: true })
      .limit(BOARD_SIZE);

    if (result.error) {
      showBoardMessage("score-board", boardErrorText(result.error));
      return;
    }
    for (const row of result.data) {
      rows.push({ name: getProfileName(row), value: Number(row.best_score).toLocaleString("th-TH"), isMe: isMe(row.user_id) });
    }
    await loadMyBestScore();
  }

  showBoard("score-board", rows, "ยังไม่มีใครส่งคะแนน");
  showMyStats();
}

// คะแนนดีที่สุดของเราเอง (อาจไม่ติด 10 อันดับ)
async function loadMyBestScore() {
  const me = getCurrentUser();
  if (me === null) {
    return;
  }
  const result = await db
    .from("game_scores")
    .select("best_score")
    .eq("game_id", statsGame.id)
    .eq("user_id", me.id)
    .maybeSingle();

  if (!result.error && result.data !== null) {
    myBestScore = result.data.best_score;
  }
}

// วาดกระดาน 1 คอลัมน์:  1  wxsan  2.5 ชม.
function showBoard(listId, rows, emptyText) {
  const list = document.getElementById(listId);
  list.textContent = "";

  if (rows.length === 0) {
    list.appendChild(makeElement("li", "board-empty", emptyText));
    return;
  }

  for (let i = 0; i < rows.length; i++) {
    const item = makeElement("li", "board-row");
    if (rows[i].isMe) {
      item.classList.add("is-me"); // แถวของเรา: ไฮไลต์ไว้ (ดูใน abyss.css)
    }
    item.appendChild(makeElement("span", "board-place", String(i + 1)));
    const name = makeElement("span", "board-name", rows[i].name);
    name.title = rows[i].name; // ชื่อยาวโดนตัด → เอาเมาส์ชี้ดูชื่อเต็ม
    item.appendChild(name);
    item.appendChild(makeElement("span", "board-value", rows[i].value));
    list.appendChild(item);
  }
}

function showBoardMessage(listId, text) {
  const list = document.getElementById(listId);
  list.textContent = "";
  list.appendChild(makeElement("li", "board-empty", text));
}

// ใต้กระดาน: เวลาเล่น / คะแนนดีที่สุดของเรา
function showMyStats() {
  const box = document.getElementById("my-stats");
  if (statsGame === null) {
    return;
  }
  box.textContent = "";

  if (getCurrentUser() === null) {
    const link = makeElement("a", "", "เข้าสู่ระบบ");
    link.href = makeLoginLink(); // common.js
    box.appendChild(link);
    box.appendChild(document.createTextNode(statsGame.score ? " เพื่อบันทึกเวลาเล่นและคะแนนของคุณ" : " เพื่อบันทึกเวลาเล่นของคุณ"));
  } else {
    const lines = ["เวลาเล่นของคุณ: " + formatPlayTime(savedSeconds + unsavedSeconds)];
    if (statsGame.score && myBestScore !== null) {
      lines.push("คะแนนดีที่สุดของคุณ: " + formatScore(myBestScore));
    }
    box.appendChild(makeElement("span", "my-stats-lines", lines.join("\n")));
  }

  if (lastScoreText !== "") {
    box.appendChild(makeElement("span", "my-stats-latest", lastScoreText));
  }
}

function getProfileName(row) {
  if (row.profiles && row.profiles.username) {
    return row.profiles.username;
  }
  return "ผู้เล่น";
}

function isMe(userId) {
  const me = getCurrentUser();
  return me !== null && me.id === userId;
}

// error ที่แปลว่า "ยังไม่ได้รัน game-page.sql" (ไม่มีตาราง / ไม่มีฟังก์ชัน)
function isMissingSetup(error) {
  return ["PGRST205", "PGRST202", "PGRST200", "42P01", "42883"].includes(error.code);
}

function boardErrorText(error) {
  if (isMissingSetup(error)) {
    console.error(error);
    return "ยังไม่ได้เปิดระบบอันดับ (รัน supabase/game-page.sql ก่อน)";
  }
  return translateError(error);
}
