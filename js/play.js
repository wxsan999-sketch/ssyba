/* =====================================================================
   play.js — โค้ดหลักของหน้าเล่นเกม (play.html)

   เปิดหน้านี้ด้วยลิงก์ play.html?id=3  (3 = id ของเกมใน js/games-data.js)
   หน้านี้จะ:
     1) ใส่ตัวเกมลงในกรอบ <iframe> (เกมที่ต้องล็อกอิน → ขึ้นปุ่มให้เข้าสู่ระบบก่อน)
     2) โชว์ชื่อเกม, คะแนนเฉลี่ย, ปุ่มให้ดาว และปุ่มเก็บลง Library
     3) โชว์เกมอื่น ๆ ด้านขวา
     4) เรียก js/comments.js (ความคิดเห็น) และ js/play-stats.js (เวลาเล่น/คะแนน/อันดับ)
   ===================================================================== */

let playingGame = null; // ข้อมูลเกมที่กำลังเล่น (Object จาก GAMES)

document.addEventListener("DOMContentLoaded", startPlayPage);

async function startPlayPage() {
  // อ่าน ?id=3 จากลิงก์ (สไลด์ Week 7: URLSearchParams) แล้วแปลงเป็นตัวเลข
  const gameId = Number(new URLSearchParams(window.location.search).get("id"));
  playingGame = findGame(gameId); // cards.js

  await loadAccount();  // account.js: ใครล็อกอินอยู่ / ดาว / Library
  showUserInHeader();   // common.js
  showOtherGames();

  if (playingGame === null || !playingGame.url) {
    showMissingGame();
    return;
  }

  document.title = playingGame.title + " - SSyba";
  showGameInfo();
  setupFullscreenButton();

  // เกมที่ต้องล็อกอิน แต่ยังไม่ล็อกอิน → ยังไม่โหลดเกม ขึ้นปุ่มเข้าสู่ระบบแทน
  if (playingGame.needsLogin && getCurrentUser() === null) {
    showLoginToPlay();
  } else {
    showGameFrame();
    setupPlayStats(playingGame); // play-stats.js: เริ่มนับเวลาเล่น
  }

  loadBoards(playingGame);       // play-stats.js: กระดานอันดับ (ดูได้แม้ยังไม่ล็อกอิน)
  setupComments(playingGame);    // comments.js
}


/* ---------- 1) กรอบเกม ---------- */

function showGameFrame() {
  const frame = document.getElementById("game-iframe");
  frame.title = "เกม " + playingGame.title;
  frame.src = playingGame.url;
  frame.hidden = false;

  frame.addEventListener("load", function () {
    // ถ้าเกมพาไปหน้าอื่นของเว็บเรา (เช่น หน้าเข้าสู่ระบบ หรือหน้าแรก) → เปิดหน้านั้นเต็มหน้าต่างแทน
    // ไม่ให้เว็บซ้อนอยู่ในกรอบเกม (เกมอยู่ในโฟลเดอร์ games/ ทั้งหมด)
    try {
      const framePage = frame.contentWindow.location;
      if (framePage.origin === window.location.origin && !framePage.pathname.includes("/games/")) {
        window.location.href = framePage.href;
        return;
      }
    } catch (error) {
      // เกมจากเว็บอื่น อ่านที่อยู่ไม่ได้ → ปล่อยไว้
    }
    frame.focus(); // ให้กดคีย์บอร์ดเล่นได้ทันที ไม่ต้องคลิกที่เกมก่อน
  });
}

// เกมที่ต้องล็อกอินก่อนเล่น (เช่น Sea Farm)
function showLoginToPlay() {
  const message = document.getElementById("frame-message");
  message.textContent = "";
  message.appendChild(makeElement("p", "frame-message-title", "เข้าสู่ระบบก่อนเล่น " + playingGame.title));
  message.appendChild(makeElement("p", "frame-message-text", "เกมนี้บันทึกฟาร์มและคะแนนไว้กับบัญชีของคุณ"));

  const link = makeElement("a", "btn btn-primary", "เข้าสู่ระบบ");
  link.href = makeLoginLink(); // common.js: ล็อกอินเสร็จแล้วกลับมาหน้านี้
  message.appendChild(link);
  message.hidden = false;
  document.querySelector(".frame-bar").hidden = true; // ยังไม่มีเกมให้ขยายเต็มจอ
}

// ลิงก์ผิด เช่น play.html?id=99
function showMissingGame() {
  document.title = "ไม่พบเกม - SSyba";
  document.getElementById("game-title").textContent = "ไม่พบเกมนี้";

  const message = document.getElementById("frame-message");
  message.textContent = "";
  message.appendChild(makeElement("p", "frame-message-title", "ไม่พบเกมนี้"));
  message.appendChild(makeElement("p", "frame-message-text", "ลิงก์อาจผิด หรือเกมถูกนำออกไปแล้ว"));
  const link = makeElement("a", "btn btn-primary", "กลับไปหน้าเกมทั้งหมด");
  link.href = "index.html";
  message.appendChild(link);
  message.hidden = false;

  // ซ่อนส่วนที่ใช้ไม่ได้เมื่อไม่มีเกม
  document.querySelector(".frame-bar").hidden = true;
  document.querySelector(".comments").hidden = true;
  document.querySelector(".side-card").hidden = true;
}

// ปุ่มเต็มจอ: ขยายกรอบเกมให้เต็มจอ (กด Esc เพื่อออก)
function setupFullscreenButton() {
  const button = document.getElementById("fullscreen-button");
  const box = document.getElementById("game-frame");

  // เบราว์เซอร์บางตัว (เช่น Safari บน iPhone) ขยายกล่องให้เต็มจอไม่ได้ → ซ่อนปุ่ม
  if (!box.requestFullscreen && !box.webkitRequestFullscreen) {
    button.hidden = true;
    return;
  }

  button.addEventListener("click", function () {
    if (box.requestFullscreen) {
      box.requestFullscreen();
    } else {
      box.webkitRequestFullscreen(); // Safari รุ่นเก่า
    }
    document.getElementById("game-iframe").focus();
  });
}


/* ---------- 2) ชื่อเกม, ดาว, Library ---------- */

function showGameInfo() {
  document.getElementById("game-title").textContent = playingGame.title;
  document.getElementById("play-meta").textContent = "โดย " + playingGame.author + " · " + playingGame.genre;
  document.getElementById("play-desc").textContent = playingGame.description;

  showRatingBox();

  const actions = document.getElementById("play-actions");
  actions.appendChild(createLibraryButton(playingGame.id)); // cards.js
  actions.addEventListener("click", handleActionClick);
}

// กล่องขวาของชื่อเกม:  4.9 ★  (12 คนให้ดาว)  +  แถวปุ่มดาว 5 ดวง
function showRatingBox() {
  const box = document.getElementById("play-rating");
  const rating = getRating(playingGame.id); // account.js → { average, count, mine }
  box.textContent = "";

  const average = makeElement("p", "play-average");
  if (rating.count === 0) {
    average.appendChild(makeElement("span", "play-average-count", "ยังไม่มีใครให้ดาว"));
  } else {
    average.appendChild(makeElement("span", "play-average-number", rating.average.toFixed(1)));
    average.appendChild(makeElement("span", "play-average-star", " ★"));
    average.appendChild(makeElement("span", "play-average-count", " (" + rating.count + " คน)"));
  }
  box.appendChild(average);

  const myRating = createMyRating(playingGame.id); // cards.js: ปุ่มดาว 5 ดวง
  myRating.addEventListener("click", handleRatingClick);
  box.appendChild(myRating);
}

async function handleRatingClick(event) {
  const star = event.target.closest(".star-btn");
  if (star === null) {
    return;
  }
  if (getCurrentUser() === null) {
    goToLogin(); // common.js
    return;
  }

  const error = await rateGame(playingGame.id, Number(star.dataset.stars)); // account.js
  if (error !== null) {
    alert(error);
    return;
  }
  showRatingBox(); // วาดคะแนนเฉลี่ยและดาวของเราใหม่
}

async function handleActionClick(event) {
  const button = event.target.closest(".library-btn");
  if (button === null) {
    return;
  }
  // ใช้ฟังก์ชันเดียวกับปุ่มบนการ์ดเกม (cards.js) — ยังไม่ล็อกอินจะพาไปหน้าเข้าสู่ระบบ
  await handleLibraryClick(button, playingGame.id);
}


/* ---------- 3) เกมอื่น (ด้านขวา) ---------- */

function showOtherGames() {
  const box = document.getElementById("other-games");

  for (const game of GAMES) {
    if (game === playingGame || !game.url) {
      continue; // ข้ามเกมที่กำลังเล่นอยู่ และเกมที่ยังไม่มีตัวเกม
    }

    const link = makeElement("a", "other-game");
    link.href = "play.html?id=" + game.id;

    // ปกเล็ก: มีรูปปก → ใช้รูป,  ไม่มี → สีไล่เฉด + อีโมจิ (เหมือนการ์ดหน้าแรก)
    const cover = makeElement("span", "other-cover");
    cover.style.backgroundImage = "linear-gradient(135deg, " + game.color1 + ", " + game.color2 + ")";
    if (game.cover) {
      const image = makeElement("img", "other-cover-art");
      image.src = game.cover;
      image.alt = "";
      cover.appendChild(image);
    } else {
      cover.appendChild(makeElement("span", "other-cover-icon", game.icon));
    }
    link.appendChild(cover);

    const text = makeElement("span", "other-text");
    text.appendChild(makeElement("span", "other-title", game.title));
    text.appendChild(makeElement("span", "other-genre", game.genre));

    const rating = getRating(game.id);
    if (rating.count > 0) {
      text.appendChild(makeElement("span", "other-rating", "★ " + rating.average.toFixed(1)));
    }
    link.appendChild(text);
    box.appendChild(link);
  }
}
